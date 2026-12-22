// A club's money beyond a seat: a meeting's ticket or a share of its cost, a seat given to someone else, and a donation. Each is an
// order like any other, opened by checkout.ts, paid by Stripe's event (order-events.ts), split and sent by the five-minute job
// (settle.ts) and refunded by the one rule (refund-rule.ts). What each kind buys is repositories/bought.ts.
import type * as W from "@foxing/types";
import { and, eq, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { GIVE_CENTS, SEAT_HOLD_MS, recurs } from "../billing";
import type { Db } from "../db";
import type { ClubMemberRole } from "../enums";
import { boughtRepo, clubsRepo, ordersRepo, profilesRepo } from "../repositories";
import type { ClubMeeting } from "../repositories/clubs";
import type { Order } from "../repositories/orders";
import { clubMeetingRsvps, clubMeetings, clubMembers, orders } from "../schema";
import { type OpenedCheckout, checkoutOpen, openCheckout, sells, sellsFor } from "./checkout";
import { requireActive, requireClub, requireLeader } from "./club-guards";
import { domainErrors } from "./errors";
import { canModerate, isActiveMember } from "./membership";
import { type Buyer, type Money, orderViews, refund } from "./orders";

type Ctx = { origin: string; isAdmin: (email: string) => boolean; now?: Date };

/**
 * One payment by a member to their club or read: the order, then its checkout, and back to the page it started on. Money the
 * leader pays into their own club is not sent to themselves.
 */
async function sell(
  m: Money,
  buyer: Buyer,
  club: clubsRepo.Club,
  ctx: Ctx,
  what: Pick<Order, "kind" | "priceKind" | "amountCents"> &
    Partial<Pick<Order, "meetingId" | "giftCode">> & { name: string; open?: Order },
): Promise<OpenedCheckout> {
  const { name, open, ...values } = what;
  const now = ctx.now ?? new Date();
  const house = (await sellsFor(m.db, club, buyer.userId, ctx.isAdmin)) === "house";
  const order =
    open ??
    (await ordersRepo
      .insertOrder(m.db, {
        ...values,
        userId: buyer.userId,
        clubId: club.id,
        currency: "usd",
        transfer: house || club.creatorId === buyer.userId ? "none" : "leader",
        createdAt: now,
        updatedAt: now,
      })
      .catch(() => {
        // The unique index on a meeting's pending orders: the buyer's other tab holds the claim.
        throw checkoutOpen();
      }));
  const back = `${ctx.origin}/${club.currentBookId ? "reads" : "clubs"}/${club.slug ?? club.id}`;
  return openCheckout(m, order, buyer, {
    line: { name, amountCents: order.amountCents, currency: "usd", monthly: false },
    trialDays: null,
    successUrl: `${back}?order=${order.id}`,
    cancelUrl: back,
  });
}

async function requireMeeting(db: Db, meetingId: string): Promise<ClubMeeting> {
  const meeting = await clubsRepo.getMeetingById(db, meetingId);
  if (!meeting) throw domainErrors.notFound("Meeting not found.");
  return meeting;
}

const live = ["paid", "past_due", "disputed"];

/** The paid orders of a meeting: its tickets, or the shares of its cost. */
function meetingOrders(db: Db, meetingId: string): Promise<Order[]> {
  return db
    .select()
    .from(orders)
    .where(and(eq(orders.meetingId, meetingId), inArray(orders.status, live)));
}

// A meeting's price or shared cost

/**
 * PUT /meetings/:id/money: a ticket price, or a cost the people coming share and what it was for; never both. Set by the club's or
 * read's leaders, or the meeting's host. The money goes to the leader, who must be able to take payments. It cannot change once
 * someone has paid.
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
  const seat = await requireActive(db, meeting.clubId, userId);
  if (!canModerate(seat.role as ClubMemberRole) && meeting.hostId !== userId)
    throw domainErrors.forbidden("Only the leaders or the meeting's host can set its price.");
  const priceCents = input.priceCents || null;
  const costCents = input.costCents || null;
  if (priceCents && costCents)
    throw domainErrors.validation("A meeting has a ticket price or a shared cost, not both.");
  if ((await meetingOrders(db, meetingId)).length > 0)
    throw domainErrors.conflict("Someone has already paid. Refund them before you change it.");
  if ((priceCents || costCents) && !(await payoutsEnabled(club.creatorId)))
    throw domainErrors.payoutsRequired(
      "The leader sets up payouts before a meeting can take money.",
    );
  const [row] = await db
    .update(clubMeetings)
    .set({ priceCents, costCents, costNote: costCents ? (input.costNote ?? null) : null })
    .where(eq(clubMeetings.id, meetingId))
    .returning();
  return row;
}

/** What each person coming pays of a shared cost: the cost over everyone going, the buyer counted in. */
function shareCents(costCents: number, going: number): number {
  return Math.ceil(costCents / Math.max(1, going));
}

/**
 * A meeting's money as every member sees it: the price, or the cost, what it was for, what each person's share is now and who has
 * paid. Null for a free meeting.
 */
export async function meetingMoney(
  db: Db,
  meeting: ClubMeeting,
  viewerId: string | null,
  known?: clubsRepo.ClubMeetingRsvp[],
): Promise<W.MeetingMoney | null> {
  if (!meeting.priceCents && !meeting.costCents) return null;
  const [paid, rsvps] = await Promise.all([
    meetingOrders(db, meeting.id),
    known ?? clubsRepo.listRsvps(db, meeting.id),
  ]);
  const going = new Set(rsvps.filter((r) => r.status === "going").map((r) => r.userId));
  const mine = paid.find((o) => o.userId === viewerId) ?? null;
  // Someone not yet going would make the group one larger.
  const count = going.size + (viewerId && !going.has(viewerId) ? 1 : 0);
  return {
    priceCents: meeting.priceCents,
    costCents: meeting.costCents,
    costNote: meeting.costNote,
    dueCents: meeting.priceCents ?? shareCents(meeting.costCents ?? 0, count),
    paidCents: paid.reduce((sum, o) => sum + o.amountCents - o.refundedCents, 0),
    paidBy: paid.flatMap((o) => (o.userId ? [o.userId] : [])),
    myOrderId: mine?.id ?? null,
  };
}

/**
 * POST /meetings/:id/checkout: buys the ticket, which is what says "going" (bought.ts), or pays a share of the cost. One open
 * checkout per person and meeting: the unique index on pending orders is the claim.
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
  const money = await meetingMoney(m.db, meeting, buyer.userId);
  if (!money || !sells(club) || meeting.isCancelled || meeting.meetingDate <= now)
    throw domainErrors.conflict("This meeting is not taking payments.");
  if (money.myOrderId) throw domainErrors.conflict("You have already paid for this meeting.");
  if (meeting.priceCents && meeting.rsvpLimit && money.paidBy.length >= meeting.rsvpLimit)
    throw domainErrors.conflict("This meeting is full.");
  const pending = and(
    eq(orders.userId, buyer.userId),
    eq(orders.meetingId, meetingId),
    eq(orders.status, "pending"),
  );
  const [open] = await m.db.select().from(orders).where(pending);
  const fresh = !!open && open.createdAt.getTime() + SEAT_HOLD_MS > now.getTime();
  if (open && !fresh) await ordersRepo.setOrder(m.db, open.id, { status: "expired" }, "pending");
  // A share that has changed since (someone else said they are going) while the first session can still be paid.
  if (open && fresh && open.amountCents !== money.dueCents) throw checkoutOpen();
  return sell(m, buyer, club, ctx, {
    kind: "ticket",
    meetingId,
    priceKind: meeting.priceCents ? "once" : "share",
    amountCents: money.dueCents,
    name: meeting.priceCents
      ? `Ticket: ${meeting.title}`
      : `Your share: ${meeting.costNote ?? meeting.title}`,
    open: open && fresh ? open : undefined,
  });
}

/** The person said they are no longer going, or was removed: their ticket goes back by the rule. Returns the cents refunded. */
export async function refundTicket(m: Money, meetingId: string, userId: string): Promise<number> {
  const mine = (await meetingOrders(m.db, meetingId)).find((o) => o.userId === userId);
  return mine ? refund(m, mine, "removed", new Date()) : 0;
}

/**
 * The meeting is called off: every ticket and share goes back, and open checkouts close. Called before the meeting is marked
 * canceled, while the rule still sees it coming. Every order is tried; the first failure is then thrown, and asking again finishes.
 */
export async function closeMeetingBilling(m: Money, meetingId: string): Promise<number> {
  const now = new Date();
  const rows = await m.db
    .select()
    .from(orders)
    .where(and(eq(orders.meetingId, meetingId), inArray(orders.status, ["pending", ...live])));
  let refunds = 0;
  const failed: unknown[] = [];
  for (const order of rows) {
    try {
      if (order.status === "pending") {
        if (order.stripeCheckoutId) await m.client.expireCheckoutSession(order.stripeCheckoutId);
        await ordersRepo.setOrder(m.db, order.id, { status: "expired" }, "pending");
      } else if ((await refund(m, order, "canceled", now)) > 0) refunds += 1;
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
  if (!sells(club) || !club.priceCents || !club.priceKind || club.priceKind === "group")
    throw domainErrors.conflict("This read is not selling seats.");
  if (club.memberApproval && club.creatorId !== buyer.userId)
    throw domainErrors.conflict("The leader approves each reader here. Ask them to invite yours.");
  return sell(m, buyer, club, ctx, {
    kind: "gift",
    priceKind: club.priceKind,
    amountCents: club.priceCents,
    giftCode: clubsRepo.generateJoinCode() + clubsRepo.generateJoinCode(),
    name: `A seat in ${club.name}, as a gift`,
  });
}

const DAY = 24 * 60 * 60_000;

/**
 * POST /gifts/:code/claim: the person who opens a paid gift's link takes its seat. A gift is claimed once. For dues, the month or
 * year it pays for starts now. The seat is held as for any buyer, so a full read or a removed person is refused the same way.
 */
export async function claimGift(
  m: Money,
  userId: string,
  code: string,
  now = new Date(),
): Promise<{ readId: string }> {
  const [order] = await m.db.select().from(orders).where(eq(orders.giftCode, code));
  if (!order || order.kind !== "gift" || order.status !== "paid" || !order.clubId)
    throw domainErrors.notFound("This gift is not there, or has been given back.");
  if (order.forUserId) {
    if (order.forUserId === userId) return { readId: order.clubId };
    throw domainErrors.conflict("This gift has already been claimed.");
  }
  const club = await requireClub(m.db, order.clubId);
  const seat = await clubsRepo.getMembership(m.db, club.id, userId);
  if (club.creatorId === userId || isActiveMember(seat?.status))
    throw domainErrors.conflict("You already have a seat here.");
  if (club.adultsOnly && !(await profilesRepo.getProfileById(m.db, userId))?.adultConfirmedAt)
    throw domainErrors.adultRequired();
  const held = await ordersRepo.holdSeat(m.db, {
    clubId: club.id,
    userId,
    payBy: new Date(now.getTime() + SEAT_HOLD_MS),
    ownCopy: false,
    shareEmail: false,
  });
  if (!held) throw domainErrors.readFull();
  const period = order.priceKind === "yearly" ? 365 * DAY : 30 * DAY;
  // The claim is the first statement and the one that can lose: two people opening the link together seat only one.
  const claimed = await m.db
    .update(orders)
    .set({
      forUserId: userId,
      periodEnd: recurs(order.priceKind) ? new Date(now.getTime() + period) : null,
      updatedAt: now,
    })
    .where(and(eq(orders.id, order.id), eq(orders.status, "paid"), isNull(orders.forUserId)))
    .returning({ id: orders.id });
  if (claimed.length === 0) {
    await ordersRepo.runBatch(m.db, [
      ordersRepo.setSeatStmt(m.db, club.id, userId, "ended", ["pending_payment"]),
    ]);
    throw domainErrors.conflict("This gift has already been claimed.");
  }
  await ordersRepo.runBatch(m.db, [
    m.db
      .update(clubMembers)
      .set({ status: "active", payBy: null, joinedAt: now })
      .where(
        and(
          eq(clubMembers.clubId, club.id),
          eq(clubMembers.userId, userId),
          eq(clubMembers.status, "pending_payment"),
        ),
      ),
    ...(await boughtRepo.clubReadSeatStmts(m.db, club.id, userId, now)),
  ]);
  return { readId: club.id };
}

/** A gifted month or year of dues has run out: the seat it paid for ends, unless its reader has since paid for their own. */
export async function endGiftedSeats(db: Db, now = new Date()): Promise<number> {
  const over = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.kind, "gift"),
        eq(orders.status, "paid"),
        isNotNull(orders.forUserId),
        lt(orders.periodEnd, now),
      ),
    )
    .limit(100);
  for (const order of over) {
    await ordersRepo.runBatch(db, [
      ordersRepo.setOrderStmt(db, order.id, { status: ordersRepo.CANCELED }, ["paid"]),
      ...boughtRepo.endStmts(db, order),
    ]);
  }
  return over.length;
}

/** POST /reads/:id/give: a member gives the club or read an amount they choose. It buys nothing; only its leader can give it back. */
export async function startGive(
  m: Money,
  buyer: Buyer,
  clubId: string,
  amountCents: number,
  ctx: Ctx,
): Promise<OpenedCheckout> {
  const club = await requireClub(m.db, clubId);
  await requireActive(m.db, clubId, buyer.userId);
  if (!sells(club) || club.creatorId === buyer.userId)
    throw domainErrors.conflict("This club is not taking donations.");
  if (amountCents < GIVE_CENTS.min || amountCents > GIVE_CENTS.max)
    throw domainErrors.validation("Give between $1 and $500.");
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

// The money helper

/** PUT /reads/:id/members/:userId/sees-money: the leader lets a member see the earnings screen, or stops it. */
export async function setSeesMoney(
  db: Db,
  leaderId: string,
  clubId: string,
  userId: string,
  seesMoney: boolean,
): Promise<void> {
  await requireLeader(db, clubId, leaderId);
  await requireActive(db, clubId, userId);
  await db
    .update(clubMembers)
    .set({ seesMoney })
    .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.userId, userId)));
}

/** Whether this person may see a read's or club's earnings: its leader, or a member the leader has let. */
export async function seesMoney(db: Db, club: clubsRepo.Club, userId: string): Promise<boolean> {
  if (club.creatorId === userId) return true;
  const seat = await clubsRepo.getMembership(db, club.id, userId);
  return !!seat?.seesMoney && isActiveMember(seat.status);
}

/** Paying is what says "going" to a meeting with a ticket price, so the free answer is refused there. A shared cost is paid after. */
export async function requireFreeRsvp(db: Db, meetingId: string, userId: string, status: string) {
  if (status !== "going") return;
  const meeting = await requireMeeting(db, meetingId);
  if (!meeting.priceCents) return;
  const [mine] = await db
    .select({ userId: clubMeetingRsvps.userId })
    .from(clubMeetingRsvps)
    .where(
      and(
        eq(clubMeetingRsvps.meetingId, meetingId),
        eq(clubMeetingRsvps.userId, userId),
        eq(clubMeetingRsvps.status, "going"),
      ),
    );
  if (!mine) throw domainErrors.paymentRequired("Pay for this meeting to say you are going.");
}

/** What a gift's link shows before it is claimed: where the seat is. Null when the gift is not there, was given back or is spent. */
export async function giftPreview(db: Db, code: string, viewerId: string) {
  const [order] = await db.select().from(orders).where(eq(orders.giftCode, code));
  if (!order?.clubId || order.kind !== "gift" || order.status !== "paid") return null;
  if (order.forUserId && order.forUserId !== viewerId) return null;
  const club = await clubsRepo.getClubById(db, order.clubId);
  if (!club) return null;
  const path = `/${club.currentBookId ? "reads" : "clubs"}/${club.slug ?? club.id}`;
  return { name: club.name, path, claimed: !!order.forUserId };
}
