// One generalized reactions table. Owner resolution (for the reaction notification) is here so the domain can notify the target's author without knowing each table's shape.
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { chunked, type Db } from "../db";
import { annotations, clubPosts, diaryEntries, reactions, readingLists } from "../schema";

export type Reaction = typeof reactions.$inferSelect;

export async function addReaction(
  db: Db,
  userId: string,
  targetType: string,
  targetId: string,
  kind: string,
): Promise<void> {
  await db.insert(reactions).values({ userId, targetType, targetId, kind }).onConflictDoNothing();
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

/** The owner of a reaction target and who may see it; null when it does not exist or takes no reactions. */
export async function resolveTarget(
  db: Db,
  targetType: string,
  targetId: string,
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
      .where(and(eq(annotations.id, targetId), isNull(annotations.removedAt)))
      .limit(1);
    return note ?? null;
  }
  if (targetType === "club_post") {
    const [post] = await db
      .select({ owner: clubPosts.authorId })
      .from(clubPosts)
      .where(and(eq(clubPosts.id, targetId), eq(clubPosts.isRemoved, false)))
      .limit(1);
    return post ? { ...post, visibility: "read", postId: targetId } : null;
  }
  if (targetType !== "diary_entry") return null;
  const [row] = await db
    .select({ owner: diaryEntries.userId, visibility: diaryEntries.visibility })
    .from(diaryEntries)
    .where(eq(diaryEntries.id, targetId))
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
  for (const chunk of chunked(targetIds)) {
    const rows = await db
      .select({
        targetId: reactions.targetId,
        kind: reactions.kind,
        count: sql<number>`count(*)`,
        mine: sql<number>`max(${reactions.userId} = ${viewerId ?? ""})`,
      })
      .from(reactions)
      .where(and(eq(reactions.targetType, targetType), inArray(reactions.targetId, chunk)))
      .groupBy(reactions.targetId, reactions.kind);
    for (const r of rows)
      out.set(r.targetId, [
        ...(out.get(r.targetId) ?? []),
        { kind: r.kind, count: Number(r.count), mine: !!r.mine },
      ]);
  }
  return out;
}

export type LikeSummary = { likeCount: number; likedByMe: boolean };

/** Per-target 'like' counts plus whether the viewer liked each; a target with no likes is absent. One grouped read + one membership read, both chunked, so no query per annotation. */
export async function likeSummary(
  db: Db,
  targetType: string,
  targetIds: string[],
  viewerId: string | null,
): Promise<Map<string, LikeSummary>> {
  const out = new Map<string, LikeSummary>();
  if (targetIds.length === 0) return out;

  for (const chunk of chunked(targetIds)) {
    const counts = await db
      .select({ targetId: reactions.targetId, n: sql<number>`count(*)` })
      .from(reactions)
      .where(
        and(
          eq(reactions.targetType, targetType),
          eq(reactions.kind, "like"),
          inArray(reactions.targetId, chunk),
        ),
      )
      .groupBy(reactions.targetId);
    for (const r of counts) out.set(r.targetId, { likeCount: Number(r.n), likedByMe: false });
  }

  if (viewerId) {
    for (const chunk of chunked(targetIds)) {
      const mine = await db
        .select({ targetId: reactions.targetId })
        .from(reactions)
        .where(
          and(
            eq(reactions.targetType, targetType),
            eq(reactions.kind, "like"),
            eq(reactions.userId, viewerId),
            inArray(reactions.targetId, chunk),
          ),
        );
      for (const r of mine) {
        const cur = out.get(r.targetId) ?? { likeCount: 0, likedByMe: false };
        out.set(r.targetId, { ...cur, likedByMe: true });
      }
    }
  }

  return out;
}
