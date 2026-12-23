// One generalized reactions table. Owner resolution (for the reaction notification) is here so the domain can notify the target's author without knowing each table's shape.
import { and, count, eq, isNull, sql } from "drizzle-orm";
import { type Db, inList } from "../db";
import { annotations, clubPosts, diaryEntries, reactions, readingLists } from "../schema";
import { notHeld } from "./safety";

export type Reaction = typeof reactions.$inferSelect;

/** Whether this reaction is new. */
export async function addReaction(
  db: Db,
  userId: string,
  targetType: string,
  targetId: string,
  kind: string,
): Promise<boolean> {
  const added = await db
    .insert(reactions)
    .values({ userId, targetType, targetId, kind })
    .onConflictDoNothing()
    .returning({ kind: reactions.kind });
  return added.length > 0;
}

export async function removeReaction(
  db: Db,
  userId: string,
  targetType: string,
  targetId: string,
  kind: string,
): Promise<void> {
  await db
    .delete(reactions)
    .where(
      and(
        eq(reactions.userId, userId),
        eq(reactions.targetType, targetType),
        eq(reactions.targetId, targetId),
        eq(reactions.kind, kind),
      ),
    );
}

export async function countReactions(
  db: Db,
  targetType: string,
  targetId: string,
  kind: string,
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(reactions)
    .where(
      and(
        eq(reactions.targetType, targetType),
        eq(reactions.targetId, targetId),
        eq(reactions.kind, kind),
      ),
    );
  return row?.n ?? 0;
}

export async function hasReacted(
  db: Db,
  userId: string,
  targetType: string,
  targetId: string,
  kind: string,
): Promise<boolean> {
  const [row] = await db
    .select({ x: sql<number>`1` })
    .from(reactions)
    .where(
      and(
        eq(reactions.userId, userId),
        eq(reactions.targetType, targetType),
        eq(reactions.targetId, targetId),
        eq(reactions.kind, kind),
      ),
    )
    .limit(1);
  return !!row;
}

export type ReactionTarget = {
  owner: string;
  visibility: string;
  /** A note shared with a read: the gate of that read decides who may see it. */
  readId?: string | null;
  chapterId?: string | null;
  /** A post in a read's talk: whoever the gate shows its thread may react to it. */
  postId?: string;
};

/** The owner of a reaction target and who may see it; null when it does not exist, takes no reactions, or is held from this viewer. */
export async function resolveTarget(
  db: Db,
  targetType: string,
  targetId: string,
  viewerId: string,
): Promise<ReactionTarget | null> {
  if (targetType === "reading_list") {
    const [row] = await db
      .select({ owner: readingLists.userId, isPublic: readingLists.isPublic })
      .from(readingLists)
      .where(eq(readingLists.id, targetId))
      .limit(1);
    return row ? { owner: row.owner, visibility: row.isPublic ? "public" : "private" } : null;
  }
  if (targetType === "annotation") {
    const [note] = await db
      .select({
        owner: annotations.userId,
        visibility: annotations.visibility,
        readId: annotations.clubId,
        chapterId: annotations.chapterId,
      })
      .from(annotations)
      .where(
        and(
          eq(annotations.id, targetId),
          isNull(annotations.removedAt),
          notHeld(annotations.heldAt, annotations.userId, viewerId),
        ),
      )
      .limit(1);
    return note ?? null;
  }
  if (targetType === "club_post") {
    const [post] = await db
      .select({ owner: clubPosts.authorId })
      .from(clubPosts)
      .where(
        and(
          eq(clubPosts.id, targetId),
          eq(clubPosts.isRemoved, false),
          notHeld(clubPosts.heldAt, clubPosts.authorId, viewerId),
        ),
      )
      .limit(1);
    return post ? { ...post, visibility: "read", postId: targetId } : null;
  }
  if (targetType !== "diary_entry") return null;
  const [row] = await db
    .select({ owner: diaryEntries.userId, visibility: diaryEntries.visibility })
    .from(diaryEntries)
    .where(
      and(
        eq(diaryEntries.id, targetId),
        notHeld(diaryEntries.heldAt, diaryEntries.userId, viewerId),
      ),
    )
    .limit(1);
  return row ?? null;
}

export type ReactionCount = { kind: string; count: number; mine: boolean };

/** Every kind of reaction on each target, with whether the viewer gave it; a target with none is absent. */
export async function reactionSummary(
  db: Db,
  targetType: string,
  targetIds: string[],
  viewerId: string | null,
): Promise<Map<string, ReactionCount[]>> {
  const out = new Map<string, ReactionCount[]>();
  if (targetIds.length === 0) return out;
  const rows = await db
    .select({
      targetId: reactions.targetId,
      kind: reactions.kind,
      count: count(),
      mine: sql`max(${reactions.userId} = ${viewerId ?? ""})`.mapWith(Boolean),
    })
    .from(reactions)
    .where(and(eq(reactions.targetType, targetType), inList(reactions.targetId, targetIds)))
    .groupBy(reactions.targetId, reactions.kind);
  for (const { targetId, ...r } of rows) out.set(targetId, [...(out.get(targetId) ?? []), r]);
  return out;
}
