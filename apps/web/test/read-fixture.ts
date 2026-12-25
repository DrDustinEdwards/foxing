// One read to test the gate, notes and talk against: a writer's release, three one-file chapters, a published read of it.
import { schema } from "@foxing/core";
import { isNull } from "drizzle-orm";
import { seedBook, seedUser, db, wipe } from "./test-api";

export const NOW = new Date();
export const ago = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

/** Empties what a read test writes and makes these people. */
export async function seedPeople(ids: string[]) {
  await wipe();
  for (const id of ids) await seedUser(id);
}

/**
 * Book "rel" by "writer" and read "read" of it, published two days ago: chapter 1 opened yesterday, chapter 2 opens tomorrow, chapter 3
 * has no date. The writer leads and "co" co-leads; `members` are the other seats. Gives the three chapter ids.
 */
export async function seedRelease(
  members: Omit<typeof schema.clubMembers.$inferInsert, "clubId">[],
  read: Partial<typeof schema.clubs.$inferInsert> = {},
): Promise<string[]> {
  const d = db();
  await seedBook("rel", { slug: "r_rel", sourceType: "release", addedBy: "writer" });
  const chapters = await d
    .insert(schema.bookChapters)
    .values(
      [0, 1, 2].map((i) => ({
        bookId: "rel",
        position: i,
        title: `Chapter ${i + 1}`,
        href: `c${i}.xhtml`,
        spans: [{ href: `c${i}.xhtml`, from: 0, to: 1, weight: 100 }],
      })),
    )
    .returning({ id: schema.bookChapters.id });
  const ids = chapters.map((c) => c.id);
  await d.insert(schema.clubs).values({
    id: "read",
    name: "A read",
    creatorId: "writer",
    currentBookId: "rel",
    publishedAt: ago(48),
    ...read,
  });
  await d.insert(schema.readChapters).values([
    { clubId: "read", chapterId: ids[0], position: 0, opensAt: ago(24), intro: "Watch the door." },
    { clubId: "read", chapterId: ids[1], position: 1, opensAt: ago(-24), intro: "Later." },
    { clubId: "read", chapterId: ids[2], position: 2, opensAt: null },
  ]);
  await d
    .insert(schema.clubMembers)
    .values([
      { clubId: "read", userId: "writer", role: "owner" },
      { clubId: "read", userId: "co", role: "moderator" },
      ...members.map((m) => ({ clubId: "read", ...m })),
    ]);
  return ids;
}

/** The reader finished a chapter ten hours ago, or asked to see its talk without finishing. */
export async function markChapter(
  userId: string,
  chapterId: string,
  what: "finishedAt" | "revealedAt" = "finishedAt",
) {
  const [trip] = await db()
    .insert(schema.readThroughs)
    .values({ userId, bookId: "rel", startedAt: ago(30) })
    .onConflictDoUpdate({
      target: [schema.readThroughs.userId, schema.readThroughs.bookId],
      targetWhere: isNull(schema.readThroughs.finishedAt),
      set: { startedAt: ago(30) },
    })
    .returning({ id: schema.readThroughs.id });
  await db()
    .insert(schema.readerChapters)
    .values({
      readThroughId: trip.id,
      chapterId,
      userId,
      bookId: "rel",
      reachedAt: ago(20),
      [what]: ago(10),
      source: "done",
    });
}
