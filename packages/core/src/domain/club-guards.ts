// Who may act in a read. A read is a row of `clubs`; a seat is `active` or `past_due`. Leaders are the leader (owner) and the
// co-leaders (moderator).
import type { Db } from "../db";
import type { ClubMemberRole } from "../enums";
import * as clubsRepo from "../repositories/clubs";
import { domainErrors } from "./errors";
import * as membership from "./membership";

/**
 * The payment moves a read or seat change sets off. They are PAY's (ordersDomain); the routes pass them in, so a seat never changes
 * money by itself.
 */
export type SeatBilling = {
  /** The leader removed a paying reader: the unopened share goes back. */
  refundSeat: (readId: string, userId: string) => Promise<number>;
  /** A reader left: a monthly seat stops charging. */
  stopSeatBilling: (readId: string, userId: string) => Promise<void>;
  /** The read ended. Returns how many orders were refunded. */
  closeReadBilling: (readId: string, why: "canceled" | "finished") => Promise<number>;
  /** What canceling the read now would give back to its readers in all. */
  refundOnCancel: (readId: string) => Promise<number>;
  /** A leader deletes their account: refunded shares are taken back and the rest of their earnings paid out. */
  leaderLeaves: (userId: string) => Promise<void>;
  /** Whether this person may take payments: a leader account with payouts enabled, or one of Foxing's administrators. */
  payoutsEnabled: (userId: string) => Promise<boolean>;
};

/** No payments: nothing was ever paid, and nobody can take money, so no priced read can be published. */
export const noBilling: SeatBilling = {
  refundSeat: async () => 0,
  stopSeatBilling: async () => {},
  closeReadBilling: async () => 0,
  refundOnCancel: async () => 0,
  leaderLeaves: async () => {},
  payoutsEnabled: async () => false,
};

export async function requireActive(
  db: Db,
  clubId: string,
  userId: string,
): Promise<clubsRepo.ClubMember> {
  const m = await clubsRepo.getMembership(db, clubId, userId);
  if (!m || !membership.isActiveMember(m.status)) throw domainErrors.seatRequired();
  return m;
}

/** The leader or a co-leader. */
export async function requireModerator(
  db: Db,
  clubId: string,
  userId: string,
): Promise<clubsRepo.ClubMember> {
  const m = await requireActive(db, clubId, userId);
  if (!membership.canModerate(m.role as ClubMemberRole)) {
    throw domainErrors.forbidden("Only the read's leaders can do that.");
  }
  return m;
}

export async function requireClub(db: Db, clubId: string): Promise<clubsRepo.Club> {
  const club = await clubsRepo.getClubById(db, clubId);
  if (!club) throw domainErrors.notFound("Read not found.");
  return club;
}

/** The leader alone: publishing, price, roles, hand-over and the rest of what a co-leader may not do. */
export async function requireLeader(db: Db, clubId: string, userId: string) {
  const read = await requireClub(db, clubId);
  if (read.creatorId !== userId) {
    // A person with no seat learns nothing of a link-only read, not even that it exists.
    const m = await clubsRepo.getMembership(db, clubId, userId);
    if (!m || !membership.isActiveMember(m.status)) throw domainErrors.notFound("Read not found.");
    throw domainErrors.forbidden("Only the read's leader can do that.");
  }
  return read;
}
