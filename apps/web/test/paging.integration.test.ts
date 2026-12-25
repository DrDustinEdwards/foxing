import { schema, views } from "@foxing/core";
import { beforeAll, expect, it } from "vitest";
import { markChapter, seedRelease } from "./read-fixture";
import { api } from "./reads-seed";
import { DAY, db, seedBook, seedUser, wipe } from "./test-api";

// Every list that comes a page at a time, followed to its end. All of a list's rows are made at the same moment, so only their
// ids put them in order: a page's edge falls among equals, where a row is skipped or sent twice if the cursor is wrong.
const AT = new Date(Date.now() - DAY);
const rows = (n: number) => Array.from({ length: n }, (_, i) => `x${String(i).padStart(3, "0")}`);
/** One more than a page holds, and one to spare. */
const IDS = rows(52);
/** The feed reads its events 90 at a time and gives 30. */
const EVENTS = rows(95);

beforeAll(async () => {
  await wipe();
  const d = db();
  const adult = { adultConfirmedAt: AT, messagesOnAt: AT };
  for (const id of ["writer", "co", "reader"]) await seedUser(id, "free", adult);
  const [chapterId] = await seedRelease([{ userId: "reader" }]);
  await markChapter("reader", chapterId);
  await seedBook("classic");
  await d
    .insert(schema.clubThreads)
    .values({ id: "talk", clubId: "read", authorId: "co", title: "Talk" });
  await d.insert(schema.follows).values({ followerId: "reader", followingId: "co" });
  const createdAt = AT;
  for (const id of IDS) {
    await seedUser(id, "free", adult);
    await d.insert(schema.clubMembers).values({ clubId: "read", userId: id, joinedAt: AT });
    await d.insert(schema.clubs).values({
      id,
      name: id,
      creatorId: "co",
      currentBookId: "classic",
      publishedAt: AT,
      createdAt,
    });
    await d
      .insert(schema.clubThreads)
      .values({ id, clubId: "read", authorId: "co", title: id, createdAt });
    await d
      .insert(schema.clubPosts)
      .values({ id, threadId: "talk", authorId: "co", content: id, createdAt });
    const note = { bookId: "rel", type: "note", body: id, createdAt };
    await d.insert(schema.annotations).values({ ...note, id, userId: "reader" });
    await d.insert(schema.annotations).values({
      ...note,
      id: `shared-${id}`,
      userId: id,
      clubId: "read",
      chapterId,
      visibility: "read",
    });
    await d.insert(schema.conversations).values({
      id,
      userA: "reader",
      userB: id,
      requestedBy: id,
      acceptedAt: AT,
      lastMessageAt: AT,
    });
    await d
      .insert(schema.messages)
      .values({ id, conversationId: IDS[0], senderId: id, body: id, createdAt });
    await d
      .insert(schema.messages)
      .values({ id: `first-${id}`, conversationId: id, senderId: id, body: id, createdAt });
    await d
      .insert(schema.notifications)
      .values({ id, userId: "reader", type: "poll", title: id, createdAt });
    await d.insert(schema.reports).values({
      id,
      reporterId: "reader",
      targetType: "club_post",
      targetId: id,
      reason: "spam",
      clubId: "read",
      createdAt,
    });
    await d.insert(schema.orders).values({
      id,
      userId: id,
      clubId: "read",
      kind: "seat",
      priceKind: "once",
      amountCents: 500,
      currency: "usd",
      status: "paid",
      createdAt,
    });
  }
  for (const id of EVENTS)
    await d
      .insert(schema.activityEvents)
      .values({ id, userId: "co", type: "finished_book", bookId: "classic", data: {}, createdAt });
});

type Row = { id?: string; userId?: string; body?: string };
type Page = { nextCursor: string | null } & Record<string, Row[]>;

it.each([
  ["/reads", "reader", "reads", IDS],
  ["/reads/read/people", "reader", "people", IDS],
  ["/reads/read/reports", "writer", "reports", IDS],
  ["/reads/read/earnings", "writer", "orders", IDS],
  ["/reads/read/threads", "reader", "threads", IDS],
  ["/threads/talk", "reader", "posts", IDS],
  ["/reads/read/chapters/CHAPTER/notes", "reader", "notes", IDS.map((id) => `shared-${id}`)],
  ["/annotations", "reader", "notes", IDS],
  ["/messages", "reader", "conversations", IDS],
  [`/messages/${IDS[0]}`, "reader", "messages", [...IDS, `first-${IDS[0]}`]],
  ["/notifications", "reader", "notifications", IDS],
  ["/feed", "reader", "rows", EVENTS],
])("%s gives every row once, over its pages", async (path, user, key, ids) => {
  const [chapter] = await db()
    .select()
    .from(schema.readChapters)
    .orderBy(schema.readChapters.position);
  const seen: string[] = [];
  let cursor: string | null = "";
  let pages = 0;
  while (cursor !== null && pages++ < 10) {
    const res: { status: number; body: Page } = await api<Page>(
      `${path.replace("CHAPTER", chapter.chapterId)}?cursor=${cursor}`,
      { user },
    );
    expect(res.status).toBe(200);
    seen.push(...res.body[key].map((r) => r.id ?? r.userId ?? ""));
    cursor = res.body.nextCursor;
  }
  expect(pages).toBeGreaterThan(1);
  const others = ["writer", "co", "reader", "talk", "read"];
  expect(seen.filter((id) => !others.includes(id)).sort()).toEqual([...ids].sort());
});

it("offers no further page of notifications when the last one was exactly full", async () => {
  const page = await views.notifications(db(), "reader", { limit: IDS.length });
  expect(page.notifications).toHaveLength(IDS.length);
  expect(page.nextCursor).toBeNull();
});
