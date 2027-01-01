// What the money suites share: a stand-in for Stripe that records what it was asked and answers from what a test set, and the rows a
// paid read needs.
import {
  type BillingClient,
  type BillingSubscriptionLite,
  billing,
  DomainError,
  orderEvents,
  schema,
} from "@foxing/core";
import { eq } from "drizzle-orm";
import { expect } from "vitest";
import { callApi, DAY, db, json, seedBook, seedUser, testApi } from "./test-api";

type StripeEvent = Awaited<ReturnType<BillingClient["verifyWebhook"]>>;

/** Stripe as these tests need it: it records what it was asked and answers from what a test set. */
export function fakeStripe() {
  const asked = {
    sessions: [] as Parameters<BillingClient["createCheckoutSession"]>[0][],
    expired: [] as string[],
    portals: [] as Parameters<BillingClient["createPortalSession"]>[0][],
    paidDue: [] as string[][],
    disputesClosed: [] as string[],
    /** The keys customers were asked for with. */
    customers: new Set<string>(),
    customersDeleted: [] as string[],
    ended: [] as { id: string; when: string }[],
    refunds: [] as Call[],
    transfers: [] as Call[],
    reversals: [] as Call[],
    accounts: [] as Call[],
    payouts: [] as Call[],
    /** The accounts whose balance was asked for. */
    balances: [] as string[],
  };
  const set = {
    event: null as StripeEvent | null,
    subs: new Map<string, Partial<BillingSubscriptionLite>>(),
    current: undefined as Partial<BillingSubscriptionLite> | null | undefined,
    cardFeeCents: 59 as number | null,
    refunded: new Map<string, number>(),
    /** What Stripe has taken back of each transfer. */
    reversed: new Map<string, number>(),
    /** As Stripe does, take a share back only from money the leader has available (`balanceCents`). Off, Stripe always can. */
    refuseReversal: false,
    refuseRefund: false,
    /** The new card is declined for what is owed. */
    cardRefused: false,
    /** What each failed subscription owes. */
    dueCents: 799,
    /** Subscriptions Stripe says have been paid money, whatever Foxing wrote down. */
    paidBefore: new Set<string>(),
    /** Stripe is failing: a refund or stopping a subscription throws, as a timeout or a 500 does. */
    down: false,
    /** What opening a checkout throws: a fault at Stripe, or Stripe's plain no (a StripeError with a 4xx status). */
    checkoutError: null as Error | null,
    /** What making a customer throws. */
    customerError: null as Error | null,
    leaderReady: true,
    balanceCents: 0,
    /** A leader's money still on its way from charges that have not settled. */
    pendingCents: 0,
    payoutList: [] as {
      id: string;
      amountCents: number;
      status: string;
      sentAt: number;
      arrivesAt: number;
    }[],
  };
  // Once for the suite's run: read twice, a subscription ends its month at the same second.
  const periodEnd = Math.floor((Date.now() + 30 * DAY) / 1000);
  const sub = (
    id: string,
    over: Partial<BillingSubscriptionLite> = {},
  ): BillingSubscriptionLite => ({
    id,
    status: "active",
    currentPeriodEnd: periodEnd,
    customerId: "cus_1",
    cancelAtPeriodEnd: false,
    endedAt: null,
    orderId: null,
    plusPlan: null,
    ...over,
  });
  /** What a stored payment took from the card, tax included. */
  const charged = async (paymentIntentId: string) => {
    const [row] = await db()
      .select()
      .from(schema.orderPayments)
      .where(eq(schema.orderPayments.stripePaymentIntentId, paymentIntentId));
    return row ? row.amountCents + row.taxCents : 0;
  };
  const client: BillingClient = {
    // As Stripe does, the same key gets the same customer.
    async createCustomer(a) {
      if (set.customerError) throw set.customerError;
      asked.customers.add(a.idempotencyKey);
      return "cus_1";
    },
    async createCheckoutSession(a) {
      if (set.checkoutError) throw set.checkoutError;
      asked.sessions.push(a);
      return { id: `cs_${a.orderId}`, url: "https://stub.stripe/checkout" };
    },
    async expireCheckoutSession(id) {
      asked.expired.push(id);
    },
    async createPortalSession(a) {
      asked.portals.push(a);
      return { url: "https://stub.stripe/portal" };
    },
    async verifyWebhook() {
      if (!set.event) throw new DomainError("forbidden", "Invalid signature.", 403);
      return set.event;
    },
    async getSubscription(id) {
      return sub(id, set.subs.get(id));
    },
    async getCurrentSubscription(customerId) {
      if (set.current === null) return null;
      return sub(set.current?.id ?? "sub_plus", {
        plusPlan: "monthly",
        customerId,
        ...set.current,
      });
    },
    async endSubscription(id, when) {
      if (set.down) throw new Error("Stripe is down");
      asked.ended.push({ id, when });
      // As at Stripe: one ended now reads as canceled from then on.
      if (when === "now") {
        set.subs.set(id, { ...set.subs.get(id), status: "canceled" });
        if ((set.current?.id ?? "sub_plus") === id && set.current !== null)
          set.current = { ...set.current, status: "canceled" };
      }
    },
    async getInvoicePayment(invoiceId) {
      return `pi_${invoiceId}`;
    },
    async getPayment(paymentIntentId) {
      return {
        chargeId: `ch_${paymentIntentId}`,
        amountCents: await charged(paymentIntentId),
        cardFeeCents: set.cardFeeCents,
        refundedCents: set.refunded.get(paymentIntentId) ?? 0,
        transferGroup: asked.transfers.some((t) => t.chargeId === `ch_${paymentIntentId}`)
          ? `group_${paymentIntentId}`
          : null,
        // As `paid` below names a checkout's payment.
        orderId: paymentIntentId.replace(/^pi_/, ""),
      };
    },
    async createRefund(a) {
      if (set.down) throw new Error("Stripe is down");
      if (set.refuseRefund)
        throw new billing.StripeError(400, "charge_already_refunded", "POST refunds");
      if (asked.refunds.some((r) => r.idempotencyKey === a.idempotencyKey)) return;
      // As Stripe does, a refund of nothing is refused.
      const gone = set.refunded.get(a.paymentIntentId) ?? 0;
      const cents = a.amountCents ?? (await charged(a.paymentIntentId)) - gone;
      if (cents <= 0)
        throw new billing.StripeError(400, "parameter_invalid_integer", "POST refunds");
      asked.refunds.push(a);
      set.refunded.set(a.paymentIntentId, gone + cents);
    },
    // As Stripe does, a charge's transfers share the group Stripe named for it, and are found by it.
    async createTransfer(a) {
      const made = asked.transfers.findIndex(
        (t) => a.group === (t.chargeId ? `group_${String(t.chargeId).slice(3)}` : t.group),
      );
      if (made >= 0) return { id: `tr_${made + 1}` };
      asked.transfers.push(a);
      return { id: `tr_${asked.transfers.length}` };
    },
    async reverseTransfer(a) {
      if (asked.reversals.some((r) => r.idempotencyKey === a.idempotencyKey)) return true;
      if (set.refuseReversal) {
        if (a.amountCents > set.balanceCents) return false;
        set.balanceCents -= a.amountCents;
      }
      asked.reversals.push(a);
      set.reversed.set(a.transferId, (set.reversed.get(a.transferId) ?? 0) + a.amountCents);
      return true;
    },
    async getTransfer(transferId) {
      return {
        reversedCents: set.reversed.get(transferId) ?? 0,
        accountId: String(asked.transfers[Number(transferId.slice(3)) - 1].accountId),
        currency: "usd",
      };
    },
    async createLeaderAccount(a) {
      asked.accounts.push(a);
      return { accountId: "acct_new" };
    },
    async createLeaderLink(a) {
      return { url: `https://stub.stripe/${a.to}` };
    },
    async getLeaderAccount() {
      return {
        transfersActive: set.leaderReady,
        payoutsEnabled: set.leaderReady,
        restricted: false,
        country: "US",
        currency: "usd",
      };
    },
    async getLeaderBalance(accountId) {
      asked.balances.push(accountId);
      return { availableCents: set.balanceCents, pendingCents: set.pendingCents };
    },
    async listLeaderPayouts() {
      return { payouts: set.payoutList, nextCursor: null };
    },
    async createLeaderPayout(a) {
      asked.payouts.push(a);
    },
    // Each owes one invoice.
    async listDue(subscriptionIds) {
      return subscriptionIds.map((id) => ({
        id: `in_${id}`,
        subscriptionId: id,
        amountCents: set.dueCents,
      }));
    },
    async payWhatIsDue(_customerId, due) {
      asked.paidDue.push(due.map((invoice) => invoice.subscriptionId));
      return set.cardRefused ? { paid: 0, owed: due.length } : { paid: due.length, owed: 0 };
    },
    async hasPaid(id) {
      return set.paidBefore.has(id);
    },
    async closeDispute(id) {
      asked.disputesClosed.push(id);
    },
    async deleteCustomer(id) {
      asked.customersDeleted.push(id);
    },
  };
  const api = testApi({
    // Whoever is an administrator has also passed Access.
    checkAdminAccess: async () => true,
    resolveBilling: () => ({
      client,
      prices: { monthly: "price_monthly", annual: "price_annual" },
    }),
  });
  const m = { db: db(), client };
  let n = 0;
  /** One Stripe event, through the same code the webhook route runs. */
  const send = (type: string, object: Call, account: string | null = null) =>
    orderEvents.handleStripeEvent(m, { id: `evt_${++n}_${type}`, type, object, account });
  return { asked, set, client, api, m, send };
}

export type Call = Record<string, unknown>;
export type Fake = ReturnType<typeof fakeStripe>;

export async function adult(id: string, values: Partial<typeof schema.profiles.$inferInsert> = {}) {
  await seedUser(id, "free", { adultConfirmedAt: new Date(), ...values });
}

/** A published, priced read led by `leader`, who can be paid. */
export async function pricedRead(
  id: string,
  values: Partial<typeof schema.clubs.$inferInsert> = {},
  leader = "leader",
) {
  const d = db();
  if (!(await d.select().from(schema.user).where(eq(schema.user.id, leader))).length) {
    await adult(leader);
    await d.insert(schema.leaderAccounts).values({
      userId: leader,
      stripeAccountId: `acct_${leader}`,
      status: "enabled",
      payoutsEnabled: true,
      currency: "usd",
    });
  }
  await d.insert(schema.clubs).values({
    id,
    name: `Read ${id}`,
    creatorId: leader,
    priceCents: 1000,
    currency: "usd",
    priceKind: "once",
    publishedAt: new Date(),
    ...values,
  });
}

/** Gives the read `opened` chapters already open and `closed` still to come. */
export async function datedChapters(
  readId: string,
  opened: number,
  closed: number,
  at = Date.now() - DAY,
) {
  await seedBook(`book_${readId}`);
  const d = db();
  // A read's chapters are its book's; a published row with no book is a book club.
  await d
    .update(schema.clubs)
    .set({ currentBookId: `book_${readId}` })
    .where(eq(schema.clubs.id, readId));
  for (let i = 0; i < opened + closed; i++) {
    const chapterId = `${readId}_ch${i}`;
    await d.insert(schema.bookChapters).values({
      id: chapterId,
      bookId: `book_${readId}`,
      position: i,
      title: `Chapter ${i + 1}`,
      href: `c${i}.xhtml`,
    });
    await d.insert(schema.readChapters).values({
      clubId: readId,
      chapterId,
      position: i,
      opensAt: new Date(i < opened ? at : Date.now() + 30 * DAY),
    });
  }
}

export const post = (f: Fake, path: string, user: string, body: unknown = {}) =>
  callApi(f.api, path, { method: "POST", user, body });

export const call = (f: Fake, method: string, path: string, user: string, body?: unknown) =>
  callApi(f.api, path, { method, user, body });

/** Starts a seat checkout and returns its order id. */
export async function startSeat(f: Fake, readId: string, user: string, body: unknown = {}) {
  const res = await post(f, `/reads/${readId}/checkout`, user, body);
  expect(res.status).toBe(200);
  return (await json<{ orderId: string }>(res)).orderId;
}

/** Stripe says a checkout was paid. */
export const paid = (f: Fake, orderId: string, extra: Call = {}) =>
  f.send("checkout.session.completed", {
    id: `cs_${orderId}`,
    payment_status: "paid",
    metadata: { order_id: orderId },
    customer: `cus_${orderId}`,
    payment_intent: `pi_${orderId}`,
    ...extra,
  });

/** A reader's monthly seat in r1, its checkout paid. */
export async function subscribe(f: Fake, read: Parameters<typeof pricedRead>[1] = {}) {
  await pricedRead("r1", { priceKind: "monthly", ...read });
  await adult("reader");
  const orderId = await startSeat(f, "r1", "reader");
  await paid(f, orderId, { subscription: "sub_seat", payment_intent: null });
  return orderId;
}

/** Stripe says a subscription's invoice was paid, or what `type` says of it. */
export const invoice = (
  f: Fake,
  id: string,
  { type = "invoice.paid", sub = "sub_seat", orderId = "", ...extra }: Call & InvoiceOf = {},
) =>
  f.send(type, {
    id,
    customer: "cus_1",
    amount_paid: type === "invoice.paid" ? 1000 : 0,
    parent: {
      type: "subscription_details",
      subscription_details: {
        subscription: sub,
        ...(orderId && { metadata: { order_id: orderId } }),
      },
    },
    ...extra,
  });
/** The one line of an invoice for the time from `start` to `end`, in seconds. */
export const covers = (start: number, end: number) => ({
  lines: { data: [{ amount: 1000, period: { start, end } }] },
});
type InvoiceOf = { type?: string; sub?: string; orderId?: string };

let clock = Date.now();
/** The five-minute job, the only place a leader's share is sent or taken back. Each run is five minutes after the last. */
export const sweep = (f: Fake, now = new Date((clock += 5 * 60_000))) =>
  orderEvents.sweepPayments(f.m, () => now);

/** The job run three times at the same moment, as when a run overruns into the next. */
export function sweepTogether(f: Fake) {
  const now = new Date((clock += 5 * 60_000));
  return Promise.all([sweep(f, now), sweep(f, now), sweep(f, now)]);
}

/** A reader with a paid seat in the read, its leader's share sent; returns the order id. */
export async function buySeat(f: Fake, readId: string, user: string) {
  await adult(user);
  const orderId = await startSeat(f, readId, user);
  await paid(f, orderId);
  await sweep(f);
  return orderId;
}

export const orderOf = async (id: string) =>
  (await db().select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
export const paymentsOf = (orderId: string) =>
  db().select().from(schema.orderPayments).where(eq(schema.orderPayments.orderId, orderId));
export const profileOf = async (id: string) =>
  (await db().select().from(schema.profiles).where(eq(schema.profiles.id, id)))[0];
export const leaderOf = async (userId: string) =>
  (
    await db().select().from(schema.leaderAccounts).where(eq(schema.leaderAccounts.userId, userId))
  )[0];
