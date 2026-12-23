// Inviting people by username to a read or a book club. An invitation is a seat row in "invited": the person is told, sees the read
// even when it is link-only, and joins past the leader's approval. Nothing here says why a name could not be invited.
import type { Db } from "../db";
import { emit, type EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { getProfileByUsername } from "../repositories/profiles";
import { blockedWithLeaders } from "../repositories/safety";
import { requireClub, requireModerator } from "./club-guards";
import { domainErrors } from "./errors";
import { canJoinFrom } from "./membership";

export const INVITES_AT_ONCE = 50;

/**
 * The people leading invite by username, many at once. A name is passed over, without a reason, when nobody has it, when the person
 * is in already or waiting or was removed, or when a block stands between them and anyone leading.
 */
export async function inviteByUsername(
  db: Db,
  actor: EventActor,
  readId: string,
  usernames: string[],
): Promise<{ invited: string[]; skipped: string[] }> {
  await requireModerator(db, readId, actor.userId);
  const read = await requireClub(db, readId);
  if (!read.publishedAt || read.cancelledAt || read.isForum)
    throw domainErrors.conflict("Publish it before you invite people.");
  if (read.clubId) throw domainErrors.conflict("Its book club's members are seated already.");
  const invited: string[] = [];
  const skipped: string[] = [];
  for (const name of new Set(usernames.map((u) => u.trim().replace(/^@/, "").toLowerCase()))) {
    if (!name) continue;
    const person = await getProfileByUsername(db, name);
    const seat = person && (await clubsRepo.getMembership(db, readId, person.id));
    const may =
      !!person &&
      person.id !== actor.userId &&
      (!seat || (canJoinFrom(seat.status) && seat.status !== "invited")) &&
      !(await blockedWithLeaders(db, person.id, readId));
    if (!may) {
      skipped.push(name);
      continue;
    }
    await clubsRepo.upsertMembership(db, readId, person.id, {
      status: "invited",
      role: "member",
      invitedBy: actor.userId,
    });
    await emit(db, "read.seat.invited", actor, {
      userId: person.id,
      readId,
      readTitle: read.name,
    });
    invited.push(name);
  }
  return { invited, skipped };
}
