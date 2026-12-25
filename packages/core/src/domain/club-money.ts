// A club's money beyond a seat: a meeting's ticket or a share of its cost, a seat given to someone else, and a donation. Each is an
// order like any other, opened by checkout.ts, paid by Stripe's event (order-events.ts), split and sent by the five-minute job
// (settle.ts) and refunded by the one rule (refund-rule.ts). What each kind buys is repositories/bought.ts. book-sale.ts uses `sell` too.
import type * as W from "@foxing/types";
import { and, eq, inArray } from "drizzle-orm";
import { MIN_CHARGE_CENTS, STORE_STEPS, taxCode } from "../billing";
import { inList, type Db } from "../db";
import { clubsRepo, ordersRepo } from "../repositories";
import type { ClubMeeting } from "../repositories/clubs";
import type { Order } from "../repositories/orders";
import { clubMeetings, orders } from "../schema";
import {
  type OpenedCheckout,
  checkoutOpen,
  newOrder,
  openCheckout,
  clubPage,
  payable,
  priceFor,
  refundsOf,
  requireOpenTo,
  sells,
  sellsFor,
} from "./checkout";
import { mayEnd, requireActive, requireClub } from "./club-guards";
import { requireSupporter } from "./writer-page";
export { seesMoney, setSeesMoney } from "./club-guards";
import { domainErrors } from "./errors";
import { type Buyer, type Money, closeCheckout, orderViews, refund } from "./orders";

export * from "./club-gifts";

export type Ctx = { origin: string; isAdmin: (email: string) => boolean; now?: Date };

/**
 * One payment by a member to their club or read: the order, then its checkout, and back to the page it started on. Never the
 * leader's own: what a club takes is theirs already.
 */
export async function sell(
  m: Money,
  buyer: Buyer,
  club: clubsRepo.Club,
  ctx: Ctx,
  what: Pick<Order, "kind" | "priceKind" | "amountCents"> &
    Partial<Pick<Order, "meetingId" | "giftCode" | "bookId">> & {
      name: string;
      open?: Order;
      /** Run once a new order is written and before Stripe is asked; throws to refuse it. */
      placed?: (order: Order) => Promise<void>;
    },
): Promise<OpenedCheckout> {
  const { name, open, placed, ...values } = what;
  const now = ctx.now ?? new Date();
  if (club.creatorId === buyer.userId)
    throw domainErrors.conflict("You lead this one: what it takes comes to you.");
  const house = (await sellsFor(m.db, club, buyer.userId, ctx.isAdmin)) === "house";
  const row = {
    ...values,
    userId: buyer.userId,
    clubId: club.id,
    provider: buyer.store ?? "stripe",
    currency: "usd",
    transfer: house ? "none" : "leader",
    createdAt: now,
    updatedAt: now,
  };
  const order = open ?? (await newOrder(m.db, row, now));
  if (!open) await placed?.(order);
  const back = await clubPage(m.db, ctx.origin, club);
  return openCheckout(m, order, buyer, {
    line: {
      name,
      taxCode: taxCode(order.kind, club.isWriter),
      amountCents: order.amountCents,
      currency: "usd",
      interval: null,
    },
    trialDays: null,
    successUrl: `${back}?order=${order.id}`,
    cancelUrl: back,
    refunds: refundsOf(club, order),
  });
}

async function requireMeeting(db: Db, meetingId: string): Promise<ClubMeeting> {
  const meeting = await clubsRepo.getMeetingById(db, meetingId);
  if (!meeting) throw domainErrors.notFound("Meeting not found.");
  return meeting;
}

const live = ["paid", "past_due", "disputed"];

/** The paid orders of a meeting, or of several: tickets, or the shares of a cost. With `open`, the checkouts still open for it too. */
function meetingOrders(db: Db, meetings: string | string[], open = false): Promise<Order[]> {
  return db
    .select()
    .from(orders)
    .where(
      and(
        inList(orders.meetingId, [meetings].flat()),
        inArray(orders.status, open ? ["pending", ...live] : live),
      ),
    );
}

// A meeting's price or shared cost

/**
 * PUT /meetings/:id/money: a ticket price, or a cost the people coming share: the whole cost, what it was for and what each person
 * pays toward it, so that everyone pays the same. Set by whoever may call the meeting off: the leaders, and in a book club the
 * member who made it. The money goes to the leader, who must be able to take payments. It cannot change once someone has paid, or while someone is paying.
 */
export async function setMeetingMoney(
  db: Db,
  userId: string,
  meetingId: string,
  input: { priceCents?: number | null; costCents?: number | null; costNote?: string | null },
  payoutsEnabled: (userId: string) => Promise<boolean>,
): Promise<ClubMeeting> {
  const meeting = await requireMeeting(db, meetingId);
  const club = await requireClub(db, meeting.clubId);
  await mayEnd(db, userId, meeting.clubId, meeting.createdBy);
  const priceCents = input.priceCents || null;
  const costCents = input.costCents || null;
  if (costCents && (!priceCents || priceCents > costCents))
    throw domainErrors.validation(
      "Say what each person pays toward the cost, no more than all of it.",
    );
  const now = new Date();
  for (const order of await meetingOrders(db, meetingId, true)) {
    if (order.status !== "pending")
      throw domainErrors.conflict("Someone has already paid. Refund them before you change it.");
    if (payable(order, now))
      throw domainErrors.conflict("Someone is paying right now. Try again in half an hour.");
    // Its checkout is past its time: a payment that still arrives finds the order closed and goes back.
    await ordersRepo.setOrder(db, order.id, { status: "expired" }, "pending");
  }
  if (priceCents && !sells(club))
    throw domainErrors.conflict(
      "Publish this read first: its meetings cannot take money until it is open.",
    );
  if (priceCents && !(await payoutsEnabled(club.creatorId)))
    throw domainErrors.payoutsRequired("The leader sets up payouts before it can take money.");
  const [row] = await db
    .update(clubMeetings)
    .set({ priceCents, costCents, costNote: costCents ? (input.costNote ?? null) : null })
    .where(eq(clubMeetings.id, meetingId))
    .returning();
  return row;
}

const paidCents = (rows: Order[]) =>
  rows.reduce((sum, o) => sum + o.amountCents - o.refundedCents, 0);

/**
 * Each meeting's money as every member sees it: the price, or the cost, what it was for, what each person pays toward it and who has
 * paid. A shared cost never takes more than the cost: the last share is what is left of it. A free meeting has none.
 */
export async function meetingMoney(
  db: Db,
  meetings: ClubMeeting[],
  viewerId: string | null,
): Promise<Map<string, W.MeetingMoney>> {
  const priced = meetings.filter((m) => m.priceCents);
  const all = await meetingOrders(
    db,
    priced.map((m) => m.id),
  );
  return new Map(
    priced.map(({ id, costCents, costNote, ...m }) => {
      const priceCents = m.priceCents ?? 0;
      const paid = all.filter((o) => o.meetingId === id);
      const sum = paidCents(paid);
      return [
        id,
        {
          priceCents,
          costCents,
          costNote,
          dueCents: costCents ? Math.min(priceCents, leftOf(costCents, sum)) : priceCents,
          paidCents: sum,
          paidBy: paid.flatMap((o) => (o.userId ? [o.userId] : [])),
          myOrderId: paid.find((o) => o.userId === viewerId)?.id ?? null,
        },
      ];
    }),
  );
}

/** What is left of a shared cost: nothing once less than a card can be charged remains. */
const leftOf = (costCents: number, paid: number) =>
  costCents - paid < MIN_CHARGE_CENTS ? 0 : costCents - paid;

/**
 * What a person pays for a meeting now, given everyone else's orders for it: the ticket, or their share, which is no more than what
 * is left of the cost. Other people's open checkouts count as taken, and so does a "going" given without a ticket: the leader's own,
 * and those from before the price. Refuses a meeting that takes no payment, is full or is covered.
 */
function dueFor(
  club: clubsRepo.Club,
  meeting: ClubMeeting,
  others: Order[],
  going: string[],
  now: Date,
): number {
  if (!meeting.priceCents || !sells(club) || meeting.isCancelled || meeting.meetingDate <= now)
    throw domainErrors.conflict("This meeting is not taking payments.");
  const taken = others.filter((o) => o.status !== "pending" || payable(o, now));
  if (meeting.costCents === null) {
    const ticketed = new Set(taken.map((o) => o.userId));
    const held = taken.length + going.filter((id) => !ticketed.has(id)).length;
    if (meeting.rsvpLimit && held >= meeting.rsvpLimit)
      throw domainErrors.conflict("This meeting is full.");
    return meeting.priceCents;
  }
  const left = leftOf(meeting.costCents, paidCents(taken));
  if (left === 0) throw domainErrors.conflict("This cost is covered.");
  return Math.min(meeting.priceCents, left);
}

/**
 * POST /meetings/:id/checkout: buys the ticket, which is what says "going" (bought.ts), or pays a share of the cost. One open
 * checkout per person and meeting: the unique index on pending orders is the claim. Other people's open checkouts count as taken,
 * so a meeting's last places and the last of a cost are not sold twice.
 */
export async function startMeetingCheckout(
  m: Money,
  buyer: Buyer,
  meetingId: string,
  ctx: Ctx,
): Promise<OpenedCheckout> {
  const now = ctx.now ?? new Date();
  const meeting = await requireMeeting(m.db, meetingId);
  const club = await requireClub(m.db, meeting.clubId);
  await requireActive(m.db, meeting.clubId, buyer.userId);
  const rows = await meetingOrders(m.db, meetingId, true);
  const mine = rows.filter((o) => o.userId === buyer.userId);
  if (mine.some((o) => o.status !== "pending"))
    throw domainErrors.conflict("You have already paid for this meeting.");
  const [open] = mine;
  if (open && !payable(open, now))
    await ordersRepo.setOrder(m.db, open.id, { status: "expired" }, "pending");
  const share = meeting.costCents !== null;
  /** Everyone else who said they are going. */
  const going = async () =>
    (await clubsRepo.listRsvps(m.db, meetingId)).flatMap((r) =>
      r.status === "going" && r.userId !== buyer.userId ? [r.userId] : [],
    );
  // A shared cost, and a ticket to a meeting held in a place, are for things outside the app, which the stores leave to a card.
  const dueCents = priceFor(
    buyer,
    dueFor(
      club,
      meeting,
      rows.filter((o) => o.userId !== buyer.userId),
      await going(),
      now,
    ),
    share || meeting.meetingType !== "virtual",
  );
  const held = open && payable(open, now) ? open : undefined;
  // What is left of a cost has changed since, while the first session can still be paid.
  if (held && (held.amountCents !== dueCents || held.provider !== (buyer.store ?? "stripe")))
    throw checkoutOpen();
  return sell(m, buyer, club, ctx, {
    kind: "ticket",
    meetingId,
    priceKind: share ? "share" : "once",
    amountCents: dueCents,
    name: share ? `Your share: ${meeting.costNote ?? meeting.title}` : `Ticket: ${meeting.title}`,
    open: held,
    // Two people can ask at the same moment, each before the other's order is there. With both written, the later one gives way.
    async placed(order) {
      const ahead = (await meetingOrders(m.db, meetingId, true)).filter(
        (o) =>
          o.id !== order.id &&
          (o.status !== "pending" ||
            o.createdAt < order.createdAt ||
            (o.createdAt.getTime() === order.createdAt.getTime() && o.id < order.id)),
      );
      try {
        const due = dueFor(club, await requireMeeting(m.db, meetingId), ahead, await going(), now);
        if (priceFor(buyer, due) < order.amountCents) throw checkoutOpen();
      } catch (err) {
        await ordersRepo.setOrder(m.db, order.id, { status: "expired" }, "pending");
        throw err;
      }
    },
  });
}

/** The person said they are no longer going: their ticket goes back by the rule. Returns the cents refunded. */
export async function refundTicket(m: Money, meetingId: string, userId: string): Promise<number> {
  const mine = (await meetingOrders(m.db, meetingId)).find((o) => o.userId === userId);
  return mine ? refund(m, mine, "removed", new Date()) : 0;
}

/**
 * The meeting is called off: every ticket and share goes back, and open checkouts close. Called once the meeting is marked
 * canceled, so nothing more is sold for it. Every order is tried; the first failure is then thrown, and asking again finishes.
 */
export async function closeMeetingBilling(m: Money, meetingId: string): Promise<number> {
  const now = new Date();
  let refunds = 0;
  const failed: unknown[] = [];
  for (const order of await meetingOrders(m.db, meetingId, true)) {
    try {
      if (order.status === "pending") await closeCheckout(m, order);
      else if ((await refund(m, order, "canceled", now)) > 0) refunds += 1;
    } catch (err) {
      failed.push(err);
    }
  }
  if (failed.length > 0) throw failed[0];
  return refunds;
}

// A seat for someone else, and a donation

/**
 * POST /reads/:id/gift: pays for one seat in a read, or one month or year of a club's dues, for whoever opens the gift's link. A gift
 * never renews. Not for a read whose leader approves each reader: the leader invites them instead.
 */
export async function startGiftCheckout(
  m: Money,
  buyer: Buyer,
  clubId: string,
  ctx: Ctx,
): Promise<OpenedCheckout> {
  const club = await requireClub(m.db, clubId);
  await requireActive(m.db, clubId, buyer.userId);
  if (!sells(club) || !club.priceCents || !club.priceKind || club.isWriter)
    throw domainErrors.conflict("This read is not selling seats.");
  if (club.memberApproval)
    throw domainErrors.conflict("The leader approves each reader here. Ask them to invite yours.");
  await requireOpenTo(m.db, club, buyer.userId, ctx.now ?? new Date());
  return sell(m, buyer, club, ctx, {
    kind: "gift",
    priceKind: club.priceKind,
    amountCents: priceFor(buyer, club.priceCents),
    giftCode: clubsRepo.generateJoinCode() + clubsRepo.generateJoinCode(),
    name: `A seat in ${club.name}, as a gift`,
  });
}

/** POST /reads/:id/give: a member gives a club or read an amount, and anyone a writer. Only its leader can give it back. */
export async function startGive(
  m: Money,
  buyer: Buyer,
  clubId: string,
  amountCents: number,
  ctx: Ctx,
): Promise<OpenedCheckout> {
  const club = await requireClub(m.db, clubId);
  if (club.isWriter) await requireSupporter(m.db, club, buyer.userId);
  else await requireActive(m.db, clubId, buyer.userId);
  if (!club.isWriter && !sells(club))
    throw domainErrors.conflict("This club is not taking donations.");
  // In a phone app the amounts on offer are the store's own prices.
  if (buyer.store && !STORE_STEPS.includes(amountCents))
    throw domainErrors.validation("Choose one of the amounts shown.");
  return sell(m, buyer, club, ctx, {
    kind: "give",
    priceKind: "once",
    amountCents,
    name: `For ${club.name}`,
  });
}

/** The gifts a person has paid for in a read or club, each with its link's code until it is claimed. */
export async function listGifts(db: Db, userId: string, clubId: string): Promise<W.Gift[]> {
  const rows = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.userId, userId),
        eq(orders.clubId, clubId),
        eq(orders.kind, "gift"),
        inArray(orders.status, live),
      ),
    );
  const seen = await orderViews(db, rows, "buyer");
  return rows.map((o, i) => ({ order: seen[i], code: o.forUserId ? null : o.giftCode }));
}

/**
 * Paying is what says "going" to a meeting with a ticket price, so the free answer is refused there, except to the leader, whose
 * meeting it is, to someone who holds a ticket and is changing their answer back, and to someone going since before the price, who
 * keeps their place. A shared cost is paid after.
 */
export async function requireFreeRsvp(
  db: Db,
  meeting: ClubMeeting,
  userId: string,
  status: string,
) {
  if (status !== "going" || !meeting.priceCents || meeting.costCents) return;
  if ((await requireClub(db, meeting.clubId)).creatorId === userId) return;
  if ((await meetingOrders(db, meeting.id)).some((o) => o.userId === userId)) return;
  const answers = await clubsRepo.listRsvps(db, meeting.id);
  if (answers.some((r) => r.userId === userId && r.status === "going")) return;
  throw domainErrors.paymentRequired("Pay for this meeting to say you are going.");
}
