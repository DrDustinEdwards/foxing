// What a read's talk keeps beside its posts: who a post names (@username, and @club from the people leading), and which threads hold
// something a member has not seen. Who may read a thread is read-talk.ts's to say, so it is handed in.
import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db";
import { SEATED } from "./membership";
import { blocks, clubMembers, clubPosts, profiles, readerChapters } from "../schema";

const HANDLE = /(?:^|[^\w@])@([a-z0-9_]{2,40})/gi;
/** No post tells more than this many named people. */
const MOST = 10;

type Named = {
  readId: string;
  /** Set on a chapter's thread. */
  chapterId: string | null;
  authorId: string;
  /** Leaders alone may call the whole group. */
  leads: boolean;
  content: string;
  mayRead: (userId: string) => Promise<boolean>;
};

/**
 * The people a post names who should hear of it: those who can read its thread, never its writer, and nobody on either side of a
 * block with them. `@club` from a leader is every seat; in a chapter's thread, every seat that has finished or opened that chapter.
 */
export async function namedIn(db: Db, post: Named): Promise<string[]> {
  const names = new Set([...post.content.matchAll(HANDLE)].map((m) => m[1].toLowerCase()));
  const all = names.delete("club") && post.leads;
  const out = new Set<string>();
  if (all) {
    const seats = await db
      .select({ userId: clubMembers.userId })
      .from(clubMembers)
      .where(
        and(
          eq(clubMembers.clubId, post.readId),
          inArray(clubMembers.status, SEATED),
          ne(clubMembers.notify, "off"),
          post.chapterId
            ? or(
                inArray(clubMembers.role, ["owner", "moderator"]),
                sql`exists (select 1 from ${readerChapters} where ${readerChapters.userId} = ${clubMembers.userId}
                  and ${readerChapters.chapterId} = ${post.chapterId}
                  and (${readerChapters.finishedAt} is not null or ${readerChapters.revealedAt} is not null))`,
              )
            : undefined,
        ),
      );
    for (const s of seats) out.add(s.userId);
  }
  if (names.size > 0) {
    const people = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(inArray(profiles.username, [...names].slice(0, MOST)));
    for (const p of people) if (await post.mayRead(p.id)) out.add(p.id);
  }
  out.delete(post.authorId);
  if (out.size === 0) return [];
  const blocked = await db
    .select({ a: blocks.blockerId, b: blocks.blockedId })
    .from(blocks)
    .where(or(eq(blocks.blockerId, post.authorId), eq(blocks.blockedId, post.authorId)));
  for (const b of blocked) {
    out.delete(b.a);
    out.delete(b.b);
  }
  return [...out];
}

/** The member opened this thread: nothing in it is new to them until someone else writes again. No seat (a forum), nothing kept. */
export async function markSeen(db: Db, userId: string, readId: string, threadId: string) {
  const now = Date.now();
  await db
    .update(clubMembers)
    .set({
      seenAt: new Date(now),
      threadsSeen: sql`json_set(coalesce(${clubMembers.threadsSeen}, '{}'), ${`$."${threadId}"`}, ${now})`,
    })
    .where(and(eq(clubMembers.clubId, readId), eq(clubMembers.userId, userId)));
}

/** Of these threads, the ones with a post by someone else since the member last opened them, or since they joined. */
export async function unreadThreads(
  db: Db,
  userId: string,
  readId: string,
  threadIds: string[],
): Promise<Set<string>> {
  if (threadIds.length === 0) return new Set();
  const [[seat], latest] = await Promise.all([
    db
      .select({ joinedAt: clubMembers.joinedAt, threadsSeen: clubMembers.threadsSeen })
      .from(clubMembers)
      .where(and(eq(clubMembers.clubId, readId), eq(clubMembers.userId, userId))),
    db
      .select({ threadId: clubPosts.threadId, at: sql<number>`max(${clubPosts.createdAt})` })
      .from(clubPosts)
      .where(
        and(
          sql`${clubPosts.threadId} IN (SELECT value FROM json_each(${JSON.stringify(threadIds)}))`,
          eq(clubPosts.isRemoved, false),
          isNull(clubPosts.heldAt),
          ne(clubPosts.authorId, userId),
        ),
      )
      .groupBy(clubPosts.threadId),
  ]);
  if (!seat) return new Set();
  const since = seat.joinedAt?.getTime() ?? 0;
  const seen = seat.threadsSeen ?? {};
  return new Set(
    latest.filter((l) => Number(l.at) > (seen[l.threadId] ?? since)).map((l) => l.threadId),
  );
}
