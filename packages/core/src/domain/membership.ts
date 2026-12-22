// The seat state machine, pure: no DB. A read is a row of `clubs` and a seat a row of `club_members`; domain/seats.ts composes these
// rules with the reads and writes. Roles: owner is the leader, moderator a co-leader, member a reader.
import type { ClubMemberRole, ClubMemberStatus } from "../enums";

/** How long an unpaid seat is held for a reader who chose to pay. */
export const SEAT_HOLD_MS = 30 * 60 * 1000;
/** How long an approved reader has to pay before the seat goes back to `left`. */
export const APPROVED_PAY_MS = 72 * 60 * 60 * 1000;

/** The statuses that hold a seat: text, notes and talk are theirs. Access stays while Stripe retries a failed payment. */
export const SEATED = ["active", "past_due"] as const satisfies readonly ClubMemberStatus[];

export const ROLE_RANK: Record<ClubMemberRole, number> = {
  member: 0,
  moderator: 1,
  owner: 2,
};

export function isActiveMember(status: string | null | undefined): boolean {
  return status === "active" || status === "past_due";
}

/** From these (and from no seat at all) a reader may join; any other status already has its own next step. */
export function canJoinFrom(status: string | null | undefined): boolean {
  return status == null || status === "left" || status === "invited" || status === "ended";
}

/** Whether the status is a seat in the read: reading, or reading while Stripe retries this month's payment. */
export function holdsSeat(status: string | null | undefined): boolean {
  return status === "active" || status === "past_due";
}

export function canModerate(role: ClubMemberRole | null | undefined): boolean {
  return role === "owner" || role === "moderator";
}

/** Where joining lands. An invitation is the leader's approval already; a paid seat is never active before Stripe says paid. */
export function resolveJoinStatus(
  read: { memberApproval: boolean; maxMembers: number | null; paid?: boolean; invited?: boolean },
  seatsTaken: number,
): Extract<ClubMemberStatus, "active" | "requested" | "waitlisted" | "pending_payment"> {
  if (read.memberApproval && !read.invited) return "requested";
  if (read.maxMembers != null && seatsTaken >= read.maxMembers) return "waitlisted";
  return approvedStatus(read.paid ?? false);
}

export function approvedStatus(paid: boolean): "active" | "pending_payment" {
  return paid ? "pending_payment" : "active";
}

export function canApprove(current: string): boolean {
  return current === "requested" || current === "waitlisted";
}

/** Whether `actor` may act on `target` for a moderation action (ban/mute/role).
 *  Owners may act on anyone but themselves; moderators may act only on plain members;
 *  no one may act on an owner. */
export function canActOn(actorRole: ClubMemberRole, targetRole: ClubMemberRole): boolean {
  if (targetRole === "owner") return false;
  if (actorRole === "owner") return true;
  if (actorRole === "moderator") return targetRole === "member";
  return false;
}

/** Only the leader may change roles, never their own; leadership moves by hand-over (domain/reads.ts). */
export function canSetRole(
  actorRole: ClubMemberRole,
  targetRole: ClubMemberRole,
  newRole: ClubMemberRole,
): boolean {
  if (actorRole !== "owner") return false;
  if (targetRole === "owner" || newRole === "owner") return false;
  return true;
}

/** Successors for a deleted owner, best first: active members other than the leaver, moderators before plain members, earlier joiners first. Empty means the club goes with the account. */
export function rankSuccessors<
  M extends { userId: string; status: string; role: string; joinedAt: Date | null },
>(members: M[], leavingUserId: string): M[] {
  const joined = (m: M) => m.joinedAt?.getTime() ?? Number.POSITIVE_INFINITY;
  const mod = (m: M) => Number(canModerate(m.role as ClubMemberRole));
  return members
    .filter((m) => m.userId !== leavingUserId && isActiveMember(m.status))
    .sort((a, b) => mod(b) - mod(a) || joined(a) - joined(b));
}

export function canUnban(current: string): boolean {
  return current === "banned";
}

/** A mute lasts a bounded number of minutes; 0 clears it. Returns the epoch-ms expiry (null = unmuted); the caller supplies "now". */
export function muteUntil(nowMs: number, minutes: number): number | null {
  return minutes > 0 ? nowMs + minutes * 60_000 : null;
}

export function isMuted(mutedUntil: Date | null | undefined, nowMs: number): boolean {
  return mutedUntil != null && mutedUntil.getTime() > nowMs;
}
