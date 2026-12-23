// Inviting people by username to a read or a book club. An invitation is a seat row in "invited": the person is told, sees the read
// even when it is link-only, and joins past the leader's approval. Nothing here says why a name could not be invited.
import { and, eq } from "drizzle-orm";
import { inList, type Db } from "../db";
import { emit, type EventActor } from "../events";
import * as clubsRepo from "../repositories/clubs";
import { blockedWithLeaders } from "../repositories/safety";
import { clubMembers, profiles } from "../schema";
import { requireClub, requireModerator } from "./club-guards";
import { domainErrors } from "./errors";
import { canJoinFrom } from "./membership";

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
  if (read.isForum) throw domainErrors.conflict("A book's forum is open to everyone already.");
  if (read.cancelledAt) throw domainErrors.conflict("This read was canceled.");
  if (!read.publishedAt) throw domainErrors.conflict("Publish it before you invite people.");
  if (read.clubId) throw domainErrors.conflict("Its book club's members are seated already.");
  const names = [...new Set(usernames.map((u) => u.trim().replace(/^@/, "").toLowerCase()))].filter(
    Boolean,
  );
  const people = await db
    .select({ id: profiles.id, username: profiles.username, status: clubMembers.status })
    .from(profiles)
    .leftJoin(clubMembers, and(eq(clubMembers.userId, profiles.id), eq(clubMembers.clubId, readId)))
    .where(inList(profiles.username, names));
  const blocked = await blockedWithLeaders(
    db,
    people.map((p) => p.id),
    readId,
  );
  const asked = people.filter(
    (p) =>
      p.id !== actor.userId &&
      (!p.status || (canJoinFrom(p.status) && p.status !== "invited")) &&
      !blocked.has(p.id),
  );
  const seat = { status: "invited", role: "member", invitedBy: actor.userId } as const;
  const writes = asked.map((p) => clubsRepo.upsertMembership(db, readId, p.id, seat));
  if (writes.length > 0) {
    await db.batch(writes as [(typeof writes)[0], ...typeof writes]);
    await emit(db, "read.seat.invited", actor, {
      recipientIds: asked.map((p) => p.id),
      readId,
      readTitle: read.name,
    });
  }
  const invited = names.filter((name) => asked.some((p) => p.username === name));
  return { invited, skipped: names.filter((name) => !invited.includes(name)) };
}
