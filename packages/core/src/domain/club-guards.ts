// Who may act in a read. A read is a row of `clubs`; a seat is `active` or `past_due`. Leaders are the leader (owner) and the
// co-leaders (moderator).
import type { RefundsDue } from "@foxing/types";
import { and, eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { type Db, inList } from "../db";
import type { ClubMemberRole } from "../enums";
import * as clubsRepo from "../repositories/clubs";
import { clubMembers, clubs } from "../schema";
import { isBookClub } from "./book-clubs";
import { domainErrors } from "./errors";
import * as membership from "./membership";
import { readGate, seatState } from "./read-gate";

/** The payment moves a read or seat change sets off (seat-billing.ts); the routes pass them in, so a seat never changes money by itself. */
export type SeatBilling = {
  /** The leader removed a paying reader: what the refund rule owes them goes back. */
  refundSeat: (readId: string, userId: string) => Promise<number>;
  /** A reader left: a monthly seat stops charging. */
  stopSeatBilling: (readId: string, userId: string) => Promise<void>;
  /** The read ended, or (`ending`) a writer's membership did, at the end of each paid month. Returns how many orders were refunded. Safe to ask again. */
  closeReadBilling: (readId: string, why: "canceled" | "finished" | "ending") => Promise<number>;
  /** What canceling or finishing the read now would give back to its readers in all, or removing `userId` from it. */
  refundsDue: (
    readId: string,
    why: "canceled" | "finished" | "removed",
    userId?: string,
  ) => Promise<RefundsDue>;
  /** The read has a new leader: coming monthly payments are theirs, and their own seat is no longer one they pay for. */
  leaderChanged: (readId: string, toUserId: string) => Promise<void>;
  /** Someone deletes their account: every subscription and open checkout of theirs stops, and their cards leave Stripe. */
  buyerLeaves: (userId: string) => Promise<void>;
  /** A leader deletes their account: the writes that keep their Stripe account, for the deletion's own batch. */
  leaderLeaves: (userId: string) => Promise<BatchItem<"sqlite">[]>;
  /** A member is no longer going to a meeting they paid for: the ticket or share goes back by the rule. */
  refundTicket: (meetingId: string, userId: string) => Promise<number>;
  /** A meeting is called off: every ticket and share goes back. Safe to ask again. */
  closeMeetingBilling: (meetingId: string) => Promise<number>;
  /** Whether this person may take payments: a leader account with payouts enabled, or one of Foxing's administrators. */
  payoutsEnabled: (userId: string) => Promise<boolean>;
};

// Said of a read and of a book club alike, since one row and one set of rules serve both.
const NOT_HERE = "That read or club was not found.";
const LEADERS_ONLY = "Only the leaders can do that.";

export async function requireActive(
  db: Db,
  clubId: string,
  userId: string,
): Promise<clubsRepo.ClubMember> {
  const m = await clubsRepo.getMembership(db, clubId, userId);
  if (!m || !membership.isActiveMember(m.status)) throw domainErrors.seatRequired();
  return m;
}

/** The gate's answer for this person in this read or club. Without a seat its polls and meetings are not there at all. */
export async function seatIn(db: Db, userId: string, clubId: string, need: "post" | "leads") {
  const gate = await readGate(db, userId, clubId);
  if (!gate?.talk) throw domainErrors.notFound(NOT_HERE);
  if (!gate[need])
    throw domainErrors.forbidden(need === "leads" ? LEADERS_ONLY : "You cannot write here.");
}

/** Ending a poll or a meeting: the leaders, and in a book club the member who started it. */
export async function mayEnd(db: Db, userId: string, clubId: string, startedBy: string) {
  const own = startedBy === userId && isBookClub(await requireClub(db, clubId));
  await seatIn(db, userId, clubId, own ? "post" : "leads");
}

/** The leader or a co-leader. */
export async function requireModerator(
  db: Db,
  clubId: string,
  userId: string,
): Promise<clubsRepo.ClubMember> {
  const m = await requireActive(db, clubId, userId);
  if (!membership.canModerate(m.role as ClubMemberRole)) {
    throw domainErrors.forbidden(LEADERS_ONLY);
  }
  return m;
}

export async function requireClub(db: Db, clubId: string): Promise<clubsRepo.Club> {
  const club = await clubsRepo.getClubById(db, clubId);
  if (!club) throw domainErrors.notFound(NOT_HERE);
  return club;
}

/** A read or a book club, and never a writer's page, which writers.ts alone changes. */
export async function requireRead(db: Db, readId: string): Promise<clubsRepo.Club> {
  const read = await requireClub(db, readId);
  if (read.isWriter) throw domainErrors.notFound("Read not found.");
  return read;
}

/** The leader alone: publishing, price, roles, hand-over and the rest of what a co-leader may not do. */
export async function requireLeader(db: Db, clubId: string, userId: string) {
  const read = await requireClub(db, clubId);
  if (read.creatorId !== userId) {
    // A person with no seat learns nothing of a link-only read, not even that it exists.
    const m = await clubsRepo.getMembership(db, clubId, userId);
    if (!m || !membership.isActiveMember(m.status)) throw domainErrors.notFound(NOT_HERE);
    throw domainErrors.forbidden("Only the leader can do that.");
  }
  return read;
}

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
  return !!seat?.seesMoney && membership.isActiveMember(seat.status);
}

/** Which of these people may still hear a read's talk: anyone on a book's own talk page, and in a group whoever has a seat now. */
export async function stillIn(db: Db, readId: string, userIds: string[]): Promise<Set<string>> {
  const [read] = await db.select().from(clubs).where(eq(clubs.id, readId));
  if (!read) return new Set();
  if (read.isForum) return new Set(userIds);
  const members = await db
    .select()
    .from(clubMembers)
    .where(and(eq(clubMembers.clubId, readId), inList(clubMembers.userId, userIds)));
  return new Set(members.filter((m) => seatState(read, m).seat).map((m) => m.userId));
}
