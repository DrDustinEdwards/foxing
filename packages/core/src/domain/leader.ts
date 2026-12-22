// A leader's side of the money: their Stripe account (Stripe's own form collects the tax and bank details; Foxing stores neither),
// what their reads have earned, and the payout job.
import type * as W from "@foxing/types";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { LEFT_PAYOUT_DAYS, MIN_PAYOUT_CENTS, PAYOUT_AT_LEAST_DAYS } from "../billing";
import { ordersRepo, paymentsRepo, profilesRepo } from "../repositories";
import { requireClub } from "./club-guards";
import { seesMoney } from "./club-money";
import { DomainError, domainErrors } from "./errors";
import { leaderAccountStmts } from "./order-events";
import { type Money, orderViews } from "./orders";

const NONE: W.LeaderAccount = {
  status: "none",
  payoutsEnabled: false,
  country: null,
  currency: null,
};

async function requireAccount(m: Money, userId: string) {
  const row = await paymentsRepo.getLeaderAccount(m.db, userId);
  if (!row) throw domainErrors.notFound("Set up payouts first.");
  return row;
}

/** GET /me/leader. An account that is not ready is read from Stripe again, so the page is right the moment the leader comes back from Stripe's form. */
export async function getLeaderAccount(m: Money, userId: string): Promise<W.LeaderAccount> {
  let row = await paymentsRepo.getLeaderAccount(m.db, userId);
  if (!row) return NONE;
  if (row.status !== "enabled") {
    await ordersRepo.runBatch(m.db, await leaderAccountStmts(m, row));
    row = (await paymentsRepo.getLeaderAccount(m.db, userId)) ?? row;
  }
  return {
    status: row.status as W.LeaderAccount["status"],
    payoutsEnabled: row.payoutsEnabled,
    country: row.country,
    currency: row.currency,
  };
}

/** A link to Stripe's form. The account is made on the first ask and found on every later one. */
export async function startOnboarding(
  m: Money,
  leader: { userId: string; email: string; name: string },
  origin: string,
): Promise<string> {
  const profile = await profilesRepo.getProfileById(m.db, leader.userId);
  if (!profile?.adultConfirmedAt)
    throw new DomainError("adult_required", "Confirm that you are 18 or older first.", 403);
  let row = await paymentsRepo.getLeaderAccount(m.db, leader.userId);
  if (!row) {
    const made = await m.client.createLeaderAccount({
      email: leader.email,
      name: leader.name,
      idempotencyKey: `leader:${leader.userId}`,
    });
    await paymentsRepo.insertLeaderAccount(m.db, leader.userId, made.accountId);
    row = await requireAccount(m, leader.userId);
  }
  return leaderLink(m, row.stripeAccountId, "onboarding", origin);
}

async function leaderLink(
  m: Money,
  accountId: string,
  to: "onboarding" | "dashboard",
  origin: string,
): Promise<string> {
  const page = `${origin}/payouts?stripe=`;
  const link = await m.client.createLeaderLink({
    accountId,
    to,
    returnUrl: `${page}return`,
    // Stripe sends the leader here when the link has expired; the page asks for a new one.
    refreshUrl: `${page}refresh`,
  });
  return link.url;
}

export async function openDashboard(m: Money, userId: string, origin: string): Promise<string> {
  return leaderLink(m, (await requireAccount(m, userId)).stripeAccountId, "dashboard", origin);
}

/** What is waiting at Stripe for the leader and what has been sent to their bank. Stripe is the record; nothing here is stored. */
export async function getPayouts(
  m: Money,
  userId: string,
  cursor: string | null,
): Promise<W.LeaderPayouts> {
  const row = await requireAccount(m, userId);
  const currency = row.currency ?? "usd";
  const [balance, page] = await Promise.all([
    m.client.getLeaderBalance(row.stripeAccountId, currency),
    m.client.listLeaderPayouts(row.stripeAccountId, cursor),
  ]);
  return { currency, balanceCents: balance.availableCents, ...page };
}

const EARNINGS_PAGE = 50;

/** GET /reads/:id/earnings: the read's or club's leader, and a member the leader lets see the money. */
export async function getReadEarnings(
  m: Money,
  userId: string,
  clubId: string,
  cursor: string | null,
): Promise<W.ReadEarnings> {
  const club = await requireClub(m.db, clubId);
  if (!(await seesMoney(m.db, club, userId)))
    throw domainErrors.forbidden("Only the leader sees earnings.");
  const before = cursor ? Number(cursor) : null;
  if (before !== null && !Number.isFinite(before)) throw domainErrors.validation("Bad cursor.");
  const [sums, rows] = await Promise.all([
    paymentsRepo.sumOrdersForRead(m.db, clubId),
    paymentsRepo.listOrdersForRead(m.db, clubId, before, EARNINGS_PAGE + 1),
  ]);
  const page = rows.slice(0, EARNINGS_PAGE);
  const [buyers, seen] = await Promise.all([
    profilesRepo.getProfileSummaries(
      m.db,
      page.flatMap((o) => (o.userId ? [o.userId] : [])),
    ),
    orderViews(m.db, page, "leader"),
  ]);
  return {
    currency: club.currency ?? "usd",
    ...sums,
    orders: page.map((o, i) => ({ ...seen[i], buyer: (o.userId && buyers.get(o.userId)) || null })),
    nextCursor: rows.length > EARNINGS_PAGE ? String(page.at(-1)?.createdAt.getTime()) : null,
  };
}

const DAY_MS = 86_400_000;

/**
 * The daily payout job. Stripe bills Foxing for each month a leader is paid out, so a leader is paid at most once a calendar month:
 * the first day what they can be paid has reached the minimum and no payout of theirs is arriving this month. Less than the minimum
 * is paid once a year has passed with no payout. Their share of a refund that Stripe has yet to take back is never paid out: it
 * stays in their Stripe balance until it is taken. A leader who deleted their account is paid all that Stripe holds for them once
 * the refunds of their last seats have run out. One leader's failure (a closed bank account) is logged and does not stop the rest.
 */
export async function payLeaders(m: Money, now = new Date()) {
  const month = now.toISOString().slice(0, 7);
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  let paid = 0;
  const each = async (
    accountId: string,
    run: (currency: string) => Promise<number>,
    as = "usd",
  ) => {
    try {
      const amountCents = await run(as);
      if (amountCents <= 0) return;
      await m.client.createLeaderPayout({
        accountId,
        amountCents,
        currency: as,
        idempotencyKey: `payout:${accountId}:${month}:${amountCents}`,
      });
      paid += 1;
    } catch (err) {
      logEvent("leader_payout_failed", { accountId, error: String(err) }, { level: "error" });
    }
  };
  const leaders = await paymentsRepo.listEnabledLeaderAccounts(m.db);
  for (const row of leaders) {
    await each(
      row.stripeAccountId,
      async (currency) => {
        const { payouts } = await m.client.listLeaderPayouts(row.stripeAccountId, null);
        const sent = payouts.filter((p) => p.status !== "failed").map((p) => p.arrivesAt);
        const last = Math.max(row.createdAt.getTime(), ...sent);
        if (sent.some((at) => at >= monthStart)) return 0;
        const balance = await m.client.getLeaderBalance(row.stripeAccountId, currency);
        const held = await paymentsRepo.sumAwaitingReversal(m.db, row.userId);
        const amountCents = balance.availableCents - held;
        const overdue = now.getTime() - last >= PAYOUT_AT_LEAST_DAYS * DAY_MS;
        return amountCents >= MIN_PAYOUT_CENTS || overdue ? amountCents : 0;
      },
      row.currency ?? undefined,
    );
  }
  for (const row of await paymentsRepo.listLeftLeaders(m.db)) {
    // A deletion that did not go through leaves its leader a leader.
    if (leaders.some((l) => l.stripeAccountId === row.stripeAccountId)) continue;
    await each(
      row.stripeAccountId,
      async (currency) => {
        const balance = await m.client.getLeaderBalance(row.stripeAccountId, currency);
        if (balance.availableCents + balance.pendingCents <= 0)
          await paymentsRepo.dropLeftLeader(m.db, row.stripeAccountId);
        const due = now.getTime() - row.leftAt.getTime() >= LEFT_PAYOUT_DAYS * DAY_MS;
        return due ? balance.availableCents : 0;
      },
      row.currency ?? undefined,
    );
  }
  return { paid };
}
