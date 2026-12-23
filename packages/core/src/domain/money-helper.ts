// The money helper: a member the leader lets see what the club earns.
import { and, eq } from "drizzle-orm";
import type { Db } from "../db";
import * as clubsRepo from "../repositories/clubs";
import { clubMembers } from "../schema";
import { requireActive, requireLeader } from "./club-guards";
import { isActiveMember } from "./membership";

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
