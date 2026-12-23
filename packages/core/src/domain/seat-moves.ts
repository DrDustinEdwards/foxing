// What the people leading a read do to a seat already in it: remove, let back, mute, and make a co-leader.
import { toDate } from "@dustinedwards/site-runtime/time";
import type { Db } from "../db";
import type { ClubMemberRole } from "../enums";
import type { EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { memberLeft, requireFreeToGo } from "./book-clubs";
import { requireActive, requireClub, requireModerator, type SeatBilling } from "./club-guards";
import { domainErrors } from "./errors";
import * as membership from "./membership";

type Seat = clubsRepo.ClubMember;

/** The leader acts on anyone but themselves; a co-leader on readers only. */
async function actOn(db: Db, actor: EventActor, readId: string, targetUserId: string) {
  const by = await requireModerator(db, readId, actor.userId);
  const target = await clubsRepo.getMembership(db, readId, targetUserId);
  if (!target) throw domainErrors.notFound("That person is not in this read.");
  if (!membership.canActOn(by.role as ClubMemberRole, target.role as ClubMemberRole)) {
    throw domainErrors.forbidden("You cannot do that to a leader of this read.");
  }
  return target;
}

/**
 * Removes a person ("Removed" on screen). A paying reader gets the unopened share back. Removed from a book club, they are removed
 * from what it is reading: `gone` is every read they lost, for the route to close their live sockets.
 */
export async function banSeat(
  db: Db,
  actor: EventActor,
  readId: string,
  targetUserId: string,
  reason: string | undefined,
  billing: SeatBilling,
): Promise<{ seat: Seat; gone: string[] }> {
  const target = await actOn(db, actor, readId, targetUserId);
  const read = await requireClub(db, readId);
  await requireFreeToGo(db, read, targetUserId);
  // The money goes back first: a removal whose refund Stripe could not make has not happened, and is asked again.
  if (membership.isActiveMember(target.status)) await billing.refundSeat(readId, targetUserId);
  const seat = await clubsRepo.setMemberStatus(db, readId, targetUserId, "banned", {
    role: "member",
    bannedAt: new Date(),
    bannedBy: actor.userId,
    banReason: reason ?? null,
    payBy: null,
    shareEmail: false,
    shareEmailAt: null,
  });
  const gone = [readId, ...(await memberLeft(db, read, targetUserId, "banned", billing))];
  return { seat: seat as Seat, gone };
}

/** Lifts a ban: back to `left`, never straight to a seat, so a paid seat is paid for again. */
export async function unbanSeat(
  db: Db,
  actor: EventActor,
  readId: string,
  targetUserId: string,
): Promise<Seat> {
  await requireModerator(db, readId, actor.userId);
  const target = await clubsRepo.getMembership(db, readId, targetUserId);
  if (!target || !membership.canUnban(target.status)) {
    throw domainErrors.conflict("That person was not removed.");
  }
  const seat = await clubsRepo.setMemberStatus(db, readId, targetUserId, "left", {
    bannedAt: null,
    bannedBy: null,
    banReason: null,
  });
  return seat as Seat;
}

export async function muteSeat(
  db: Db,
  actor: EventActor,
  readId: string,
  targetUserId: string,
  minutes: number,
  nowMs: number,
): Promise<Seat> {
  const target = await actOn(db, actor, readId, targetUserId);
  if (!membership.isActiveMember(target.status))
    throw domainErrors.notFound("That person has no seat in this read.");
  const until = toDate(membership.muteUntil(nowMs, minutes));
  return (await clubsRepo.setMemberMute(db, readId, targetUserId, until, actor.userId)) as Seat;
}

/** The leader makes a seat a co-leader, or a reader again. */
export async function setSeatRole(
  db: Db,
  actor: EventActor,
  readId: string,
  targetUserId: string,
  newRole: ClubMemberRole,
): Promise<Seat> {
  const by = await requireActive(db, readId, actor.userId);
  const target = await clubsRepo.getMembership(db, readId, targetUserId);
  if (!target || !membership.isActiveMember(target.status)) {
    throw domainErrors.notFound("That person has no seat in this read.");
  }
  if (!membership.canSetRole(by.role as ClubMemberRole, target.role as ClubMemberRole, newRole)) {
    throw domainErrors.forbidden("Only the read's leader can change roles.");
  }
  return (await clubsRepo.setMemberRole(db, readId, targetUserId, newRole)) as Seat;
}
