// Taking a gifted place: what its link shows, and the claim. Paying for a gift is club-money.ts.
import type { JoinReadInput } from "@foxing/types";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { SEAT_HOLD_MS, periodDays, recurs } from "../billing";
import type { Db } from "../db";
import { DAY_MS } from "../time";
import { boughtRepo, clubsRepo, ordersRepo, profilesRepo } from "../repositories";
import { clubMembers, orders } from "../schema";
import { clubPage, requireOpenTo } from "./checkout";
import { requireClub } from "./club-guards";
import { tellGiver } from "../repositories/money-notices";
import { domainErrors } from "./errors";
import { isActiveMember } from "./membership";
import { type Money, closeCheckout } from "./orders";
import { answersTo, joinRead, requireRoom } from "./seats";

/**
 * A gift's holder who has to be let in, or to wait for a place, is put in the queue: a link-only club offers no other way to ask.
 */
async function queueFirst(
  db: Db,
  userId: string,
  club: clubsRepo.Club,
  seat: clubsRepo.ClubMember | null,
  input: JoinReadInput,
  now: Date,
) {
  if (seat?.status === "pending_payment" || seat?.status === "invited") return;
  const queued = seat?.status === "requested" || seat?.status === "waitlisted";
  if (!queued && !club.memberApproval) {
    const full = await requireRoom(db, club, seat, now).then(
      () => false,
      () => true,
    );
    if (!full) return;
  }
  const { status } = await joinRead(db, { userId }, club.id, input, { viaCode: true, now });
  if (status === "requested")
    throw domainErrors.conflict("We asked the leader to let you in. Open this link again after.");
  if (status === "waitlisted")
    throw domainErrors.conflict("You are on the waiting list. Open this link again once in.");
}

/**
 * POST /gifts/:code/claim: the person who opens a paid gift's link takes its seat. A gift is claimed once. For dues, the month or
 * year it pays for starts now. The seat is held as for any buyer, and whoever could not join for free is refused the same way. The
 * claim and the seat are one batch, each checking the gift is still paid and this person's, so asking again finishes a claim that
 * was cut short and never seats a second person.
 */
export async function claimGift(
  m: Money,
  userId: string,
  code: string,
  input: JoinReadInput = {},
  now = new Date(),
): Promise<{ readId: string }> {
  const [order] = await m.db.select().from(orders).where(eq(orders.giftCode, code));
  if (!order || order.kind !== "gift" || order.status !== "paid" || !order.clubId)
    throw domainErrors.notFound("This gift is not there, or has been given back.");
  const taken = domainErrors.conflict("This gift has already been claimed.");
  if (order.forUserId && order.forUserId !== userId) throw taken;
  const club = await requireClub(m.db, order.clubId);
  const seat = await clubsRepo.getMembership(m.db, club.id, userId);
  const claimedNow = async () => {
    // A checkout of their own for the same seat closes: the gift is the seat, and nothing should start charging beside it.
    const own = await ordersRepo.getPendingOrder(m.db, userId, { clubId: club.id, kind: "seat" });
    if (own) await closeCheckout(m, own);
    await tellGiver(m.db, order, userId);
    return { readId: club.id };
  };
  if (club.creatorId === userId || isActiveMember(seat?.status)) {
    // In case the first try claimed the gift and stopped before the rest.
    if (order.forUserId) return claimedNow();
    throw domainErrors.conflict("You already have a seat here.");
  }
  if (club.adultsOnly && !(await profilesRepo.getProfileById(m.db, userId))?.adultConfirmedAt)
    throw domainErrors.adultRequired();
  if (seat?.status === "banned") throw domainErrors.forbidden("You were removed from this read.");
  await requireOpenTo(m.db, club, userId, now);
  await queueFirst(m.db, userId, club, seat, input, now);
  // A gift pays for the place; the person taking it still agrees to the rules and answers the questions.
  const asked = answersTo(club, input, seat);
  const held = await ordersRepo.holdSeat(m.db, {
    clubId: club.id,
    userId,
    payBy: new Date(now.getTime() + SEAT_HOLD_MS),
    ownCopy: false,
    shareEmail: false,
  });
  if (!held) throw domainErrors.readFull();
  const period = periodDays(order.priceKind) * DAY_MS;
  const mine = sql`EXISTS (SELECT 1 FROM orders WHERE id = ${order.id} AND status = 'paid' AND for_user_id = ${userId})`;
  const [claimed] = await m.db.batch([
    // The one that can lose: two people opening the link together seat only one.
    m.db
      .update(orders)
      .set({
        forUserId: userId,
        periodEnd: recurs(order.priceKind)
          ? sql`coalesce(${orders.periodEnd}, ${now.getTime() + period})`
          : null,
        updatedAt: now,
      })
      .where(
        and(
          eq(orders.id, order.id),
          eq(orders.status, "paid"),
          or(isNull(orders.forUserId), eq(orders.forUserId, userId)),
        ),
      )
      .returning({ id: orders.id }),
    m.db
      .update(clubMembers)
      .set({ status: "active", payBy: null, joinedAt: now, ...asked })
      .where(
        and(
          eq(clubMembers.clubId, club.id),
          eq(clubMembers.userId, userId),
          eq(clubMembers.status, "pending_payment"),
          mine,
        ),
      ),
    // Whoever loses gives back the seat held here, never one that was already theirs to pay for, and keeps an invitation they had.
    ...(seat?.status === "pending_payment"
      ? []
      : [
          ordersRepo.setSeatStmt(
            m.db,
            club.id,
            userId,
            seat?.status === "invited" ? "invited" : "ended",
            ["pending_payment"],
          ),
        ]),
    ...(await boughtRepo.clubReadSeatStmts(m.db, club.id, userId, now)),
  ]);
  if (claimed.length === 0) throw taken;
  return claimedNow();
}

/** What a gift's link shows before it is claimed: where the seat is. Null when the gift is not there, was given back or is spent. */
export async function giftPreview(db: Db, code: string, viewerId: string) {
  const [order] = await db.select().from(orders).where(eq(orders.giftCode, code));
  if (!order?.clubId || order.kind !== "gift" || order.status !== "paid") return null;
  if (order.forUserId && order.forUserId !== viewerId) return null;
  const club = await clubsRepo.getClubById(db, order.clubId);
  if (!club) return null;
  return {
    name: club.name,
    path: await clubPage(db, "", club),
    claimed: !!order.forUserId,
    rules: club.rules,
    questions: club.joinQuestions ?? [],
  };
}
