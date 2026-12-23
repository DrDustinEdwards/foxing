// Reactions over the one reactions table. Target existence is checked via owner resolution; a new reaction notifies the target's author (never self).
import { LEADER_REACTION, POST_REACTIONS } from "@foxing/types";
import type { Db } from "../db";
import { emit, type EventActor } from "../events";
import * as readerSocial from "../repositories/reader-social";
import * as reactionsRepo from "../repositories/reactions";
import * as socialRepo from "../repositories/social";
import type { ReactionTarget } from "../repositories/reactions";
import { maySeeSharedNote } from "./note-lists";
import { postViewer } from "./read-posts";
import { hasPublicProfile } from "./visibility";
import type { ReactionInput } from "../validators/social";
import { domainErrors } from "./errors";

/** Whoever may see a thing may react to it: a note shared with a read by that read's gate, a review by its audience. */
async function canReact(
  db: Db,
  viewerId: string,
  type: ReactionInput["targetType"],
  target: ReactionTarget,
): Promise<boolean> {
  const { owner, visibility } = target;
  if (owner === viewerId) return true;
  // A list and a review are the profile's own pages; a public note is the book's.
  if (type !== "annotation" && !(await hasPublicProfile(db, owner))) return false;
  if (visibility === "public") return true;
  if (target.readId) return maySeeSharedNote(db, viewerId, { ...target, readId: target.readId });
  if (visibility === "friends") {
    return (await socialRepo.listCloseFriendOfIds(db, viewerId)).includes(owner);
  }
  return visibility === "club" && readerSocial.shareAClub(db, viewerId, owner);
}

export async function addReaction(db: Db, actor: EventActor, input: ReactionInput): Promise<void> {
  const kind = input.kind ?? "like";
  const { targetType, targetId } = input;
  const target = await reactionsRepo.resolveTarget(db, targetType, targetId, actor.userId);
  const post = target?.postId ? await postViewer(db, actor.userId, target.postId) : null;
  // A target the actor cannot read answers like a missing one: no existence oracle for private rows.
  if (!target || !(target.postId ? post : await canReact(db, actor.userId, targetType, target))) {
    throw domainErrors.notFound("That item no longer exists.");
  }
  // A post takes the fixed five, and "Good point" from the people leading its read; anything else is not a reaction.
  if (target.postId) {
    const leaderMark = kind === LEADER_REACTION;
    if (!leaderMark && !(POST_REACTIONS as readonly string[]).includes(kind))
      throw domainErrors.validation("That is not a reaction.");
    if (leaderMark && !post?.leads)
      throw domainErrors.forbidden("Only the people leading a read mark a good point.");
  }
  const ownerId = target.owner;

  const isNew = await reactionsRepo.addReaction(
    db,
    actor.userId,
    input.targetType,
    input.targetId,
    kind,
  );

  // Notify the target owner once, on a new reaction, and never for reacting to your own.
  if (isNew && ownerId !== actor.userId) {
    await emit(db, "reaction.created", actor, {
      ownerId,
      targetType: input.targetType,
      targetId: input.targetId,
      kind,
    });
  }
}

export async function removeReaction(
  db: Db,
  actor: EventActor,
  input: ReactionInput,
): Promise<void> {
  const kind = input.kind ?? "like";
  await reactionsRepo.removeReaction(db, actor.userId, input.targetType, input.targetId, kind);
}
