import { env } from "cloudflare:test";
import { billing, dailyMessage, finishEndedReads, push, schema } from "@foxing/core";
import type { TodayPage } from "@foxing/types";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, seedBook, seedUser, testApi, db, wipe } from "./test-api";

type Req = Parameters<typeof callApi>[2];
const call = (path: string, req?: Req) => callApi(testApi(), path, req);

const HOUR = 60 * 60 * 1000;
// 13:10 UTC: 08:10 in New York, the default daily time's half hour.
const NOW = Date.UTC(2026, 0, 15, 13, 10, 0);

/** A published read of book b1 led by `leader`: chapters that opened 50, 26 and 2 hours ago, and one that opens in 22 hours. */
async function seedRead(id = "r1", title = "Emma in January") {
  const d = db();
  await d.insert(schema.clubs).values({
    id,
    name: title,
    slug: id,
    creatorId: "leader",
    currentBookId: "b1",
    publishedAt: new Date(NOW - 100 * HOUR),
  });
  await d.insert(schema.clubMembers).values({
    clubId: id,
    userId: "leader",
    role: "owner",
    status: "active",
    joinedAt: new Date(NOW - 100 * HOUR),
  });
  const opens = [NOW - 50 * HOUR, NOW - 26 * HOUR, NOW - 2 * HOUR, NOW + 22 * HOUR];
  for (const [i, at] of opens.entries()) {
    await d.insert(schema.readChapters).values({
      clubId: id,
      chapterId: `c${i + 1}`,
      position: i + 1,
      opensAt: new Date(at),
      intro: i === 3 ? "A word before you start." : null,
    });
  }
}

/** Moves the read's dates, which are set around NOW, to be around `at`: GET /today runs on the real clock. */
const moveRead = (at: number) =>
  db()
    .update(schema.readChapters)
    .set({ opensAt: sql`${schema.readChapters.opensAt} + ${at - NOW}` });

async function seat(userId: string, readId = "r1", status = "active", joinedHoursAgo = 100) {
  await db()
    .insert(schema.clubMembers)
    .values({
      clubId: readId,
      userId,
      status,
      joinedAt: new Date(NOW - joinedHoursAgo * HOUR),
    });
}

/** Finishes a chapter on the reader's one trip through b1. */
async function finish(userId: string, chapter: number, at: number) {
  const d = db();
  await d
    .insert(schema.readThroughs)
    .values({ id: `trip-${userId}`, userId, bookId: "b1", startedAt: new Date(NOW - 99 * HOUR) })
    .onConflictDoNothing();
  await d.insert(schema.readerChapters).values({
    readThroughId: `trip-${userId}`,
    chapterId: `c${chapter}`,
    userId,
    bookId: "b1",
    finishedAt: new Date(at),
    source: "done",
  });
}

const daily = async (userId: string) =>
  db().select().from(schema.notifications).where(eq(schema.notifications.userId, userId));

describe("Today and the daily message (api -> core -> D1)", () => {
  beforeEach(async () => {
    await wipe();
    await seedUser("leader", "free", { timezone: "Asia/Tokyo" });
    await seedUser("ann", "free", { timezone: "America/New_York" });
    await seedBook("b1", { title: "Emma", author: "Jane Austen" });
    for (let i = 1; i <= 4; i++)
      await db()
        .insert(schema.bookChapters)
        .values({
          id: `c${i}`,
          bookId: "b1",
          position: i,
          title: `Chapter ${i}`,
          href: `${i}.xhtml`,
        });
    await seedRead();
  });

  it("GET /today needs a sign-in", async () => {
    expect((await call("/today")).status).toBe(401);
  });

  it("gives each seat today's chapter, where to continue, the leader's additions and the streak", async () => {
    await seat("ann");
    const now = Date.now();
    await moveRead(now);
    await db()
      .update(schema.readChapters)
      .set({ intro: "A word before you start." })
      .where(eq(schema.readChapters.chapterId, "c3"));
    await finish("ann", 1, now - 49 * HOUR);
    // One note on today's chapter, and one on tomorrow's, which has not opened.
    await db()
      .insert(schema.annotations)
      .values(
        ["c3", "c4"].map((chapterId) => ({
          userId: "leader",
          bookId: "b1",
          clubId: "r1",
          chapterId,
          type: "note",
          body: "Watch Mr Knightley here.",
          visibility: "read",
        })),
      );
    const res = await call("/today", { user: "ann" });
    expect(res.status).toBe(200);
    const page = (await res.json()) as TodayPage;
    expect(page.waiting).toEqual([]);
    expect(page.reads).toHaveLength(1);
    const [read] = page.reads;
    expect(read.read).toEqual({
      id: "r1",
      slug: "r1",
      title: "Emma in January",
      book: { id: "b1", slug: "book-b1", title: "Emma", author: "Jane Austen", coverUrl: null },
    });
    expect(read.chapter).toMatchObject({
      chapterId: "c3",
      title: "Chapter 3",
      isOpen: true,
      finishedAt: null,
      // The gate's row "seat, open, not finished": write yes (a shared note before finishing is accepted), group only once finished.
      gate: { text: true, guidance: true, group: false, write: true },
    });
    expect(read.continueWith?.chapterId).toBe("c2");
    expect(read).toMatchObject({
      hasIntro: true,
      leaderNoteCount: 1,
      behind: 1,
      chaptersFinished: 1,
      chapterCount: 4,
      nextOpensAt: now + 22 * HOUR,
      streak: 0,
    });
    // The answer carries counts and titles, never the note or the intro.
    expect(JSON.stringify(page)).not.toContain("Knightley");
    expect(JSON.stringify(page)).not.toContain("A word before");
  });

  it("tells a reader once when the book they finish meets a goal that is running", async () => {
    // The year on New York's calendar, where ann reads.
    const year = Number(
      new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric" }).format(),
    );
    const goal = (y: number) =>
      call("/goals", {
        method: "POST",
        user: "ann",
        body: { type: "books", target: 1, periodType: "year", year: y },
      });
    expect((await goal(year)).status).toBe(201);
    // Last year's goal, met by a book finished then: nothing finished now is news about it.
    await goal(year - 1);
    await db()
      .insert(schema.readThroughs)
      .values({
        id: "old",
        userId: "ann",
        bookId: "b1",
        startedAt: new Date(Date.UTC(year - 1, 5, 1)),
        finishedAt: new Date(Date.UTC(year - 1, 5, 9)),
      });
    const shelve = (status: string) =>
      call("/library/b1", { method: "PUT", user: "ann", body: { status } });
    const told = () =>
      db().select().from(schema.notifications).where(eq(schema.notifications.type, "goal_met"));
    await shelve("reading");
    expect(await told()).toEqual([]);
    await shelve("finished");
    expect(await told()).toMatchObject([
      { userId: "ann", title: "Goal reached", body: "You reached your goal of 1 book." },
    ]);
    // Shelved as something else and finished again, the count is the same and it is not said twice.
    await shelve("finished");
    await shelve("want");
    await shelve("finished");
    expect(await told()).toHaveLength(1);
  });

  it("leaves out a read the viewer has no seat in, and lists one that waits on them", async () => {
    await seat("ann", "r1", "invited");
    await moveRead(Date.now());
    const page = (await (await call("/today", { user: "ann" })).json()) as TodayPage;
    expect(page.reads).toEqual([]);
    expect(page.waiting).toHaveLength(1);
    expect(page.waiting[0]).toMatchObject({
      id: "r1",
      title: "Emma in January",
      state: "running",
      bookKind: "classic",
      price: null,
      seatsTaken: 1,
      canJoin: true,
      leader: { id: "leader", username: "leader" },
      seat: { role: "member", status: "invited" },
    });
    await db().update(schema.clubMembers).set({ status: "banned" });
    const none = (await (await call("/today", { user: "ann" })).json()) as TodayPage;
    expect(none).toEqual({ reads: [], waiting: [] });
  });

  it("leaves out a read whose last chapter opened over two weeks ago, for a seat and for an invitation", async () => {
    await seedUser("bea");
    await seat("ann");
    await seat("bea", "r1", "invited");
    const pages = () =>
      Promise.all(
        ["ann", "bea"].map(async (user) => {
          const page = (await (await call("/today", { user })).json()) as TodayPage;
          return [page.reads.length, page.waiting.length];
        }),
      );
    await moveRead(Date.now() - 13 * 24 * HOUR);
    expect(await pages()).toEqual([
      [1, 0],
      [0, 1],
    ]);
    await db()
      .update(schema.readChapters)
      .set({ opensAt: new Date(Date.now() - 15 * 24 * HOUR) });
    // The five-minute job marks it finished.
    expect(await finishEndedReads({ db: db(), client: billing.notConfiguredBilling() })).toBe(1);
    expect(await pages()).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });

  it("writes one daily message at the reader's own time, naming what opened since the last one", async () => {
    await seat("ann");
    // The leader is in Tokyo (22:10 there): not due. Ann is, and has never had a message: the last day's openings.
    const first = await dailyMessage.writeDailyMessages(db(), NOW);
    expect(first).toEqual({ due: 1, written: 1 });
    const [message] = await daily("ann");
    expect(message).toMatchObject({
      type: "chapter_open",
      title: "Today in Emma in January: Chapter 3",
      body: null,
      data: { readId: "r1", chapterId: "c3" },
      dedupeKey: "daily:2026-01-15",
      pushedAt: null,
    });
    expect(await daily("leader")).toHaveLength(0);

    // The next sweep, five minutes on, writes no second one.
    expect(await dailyMessage.writeDailyMessages(db(), NOW + 5 * 60_000)).toEqual({
      due: 1,
      written: 0,
    });
    // Next morning: chapter 4 has opened since. Chapter 3, still unread, is not announced again.
    const next = await dailyMessage.writeDailyMessages(db(), NOW + 24 * HOUR);
    expect(next.written).toBe(1);
    const titles = (await daily("ann")).map((n) => n.title);
    expect(titles).toContain("Today in Emma in January: Chapter 4");
    // The morning after that nothing has opened: nothing is written.
    expect((await dailyMessage.writeDailyMessages(db(), NOW + 48 * HOUR)).written).toBe(0);
  });

  it("says nothing of a chapter already finished or opened before the seat was taken", async () => {
    await seat("ann", "r1", "active", 1);
    expect((await dailyMessage.writeDailyMessages(db(), NOW)).written).toBe(0);
    await seedUser("bea", "free", { timezone: "America/New_York" });
    await seat("bea");
    await finish("bea", 3, NOW - HOUR);
    expect((await dailyMessage.writeDailyMessages(db(), NOW)).written).toBe(0);
  });

  it("follows the reader's chosen time and folds a changed schedule into the message", async () => {
    await seat("ann");
    await db()
      .update(schema.profiles)
      .set({ notificationPrefs: { dailyAt: "20:00" } })
      .where(eq(schema.profiles.id, "ann"));
    expect((await dailyMessage.writeDailyMessages(db(), NOW)).due).toBe(0);
    await db()
      .insert(schema.notifications)
      .values({
        userId: "ann",
        type: "read_changed",
        title: "The schedule changed in Emma in January",
        data: { readId: "r1" },
        pushedAt: new Date(NOW),
        createdAt: new Date(NOW),
      });
    // 01:05 UTC is 20:05 in New York.
    const evening = Date.UTC(2026, 0, 16, 1, 5, 0);
    expect(await dailyMessage.writeDailyMessages(db(), evening)).toEqual({ due: 1, written: 1 });
    const message = (await daily("ann")).find((n) => n.dedupeKey?.startsWith("daily:"));
    expect(message?.dedupeKey).toBe("daily:2026-01-15");
    expect(message?.body).toContain("The schedule changed in Emma in January.");
  });

  it("tells the leader, once, when a chapter due within a day is not ready", async () => {
    await db()
      .update(schema.bookChapters)
      .set({ status: "draft" })
      .where(eq(schema.bookChapters.id, "c4"));
    expect(await dailyMessage.writeChapterNotReady(db(), NOW)).toBe(1);
    expect(await dailyMessage.writeChapterNotReady(db(), NOW + 5 * 60_000)).toBe(0);
    const [told] = await daily("leader");
    expect(told).toMatchObject({
      type: "chapter_not_ready",
      data: { readId: "r1", chapterId: "c4" },
    });
    // Two days out, nobody is told yet.
    expect(await dailyMessage.writeChapterNotReady(db(), NOW - 30 * HOUR)).toBe(0);
  });

  it("a daily time just before midnight still gets one message a day, not one each side of it", async () => {
    await seat("ann");
    await db()
      .update(schema.profiles)
      .set({ notificationPrefs: { dailyAt: "23:45" } })
      .where(eq(schema.profiles.id, "ann"));
    // 23:50 on the 14th and 00:05 on the 15th in New York: the same half hour.
    const before = Date.UTC(2026, 0, 15, 4, 50, 0);
    expect((await dailyMessage.writeDailyMessages(db(), before)).written).toBe(1);
    expect((await dailyMessage.writeDailyMessages(db(), before + 15 * 60_000)).written).toBe(0);
    // And the next night's is not lost to the first night's key.
    expect((await dailyMessage.writeDailyMessages(db(), before + 24 * HOUR)).written).toBe(1);
  });

  it("the daily message is delivered by the sweep as an email to a reader with no phone", async () => {
    await seat("ann");
    await dailyMessage.writeDailyMessages(db(), NOW);
    const sent: push.NotificationEmail[] = [];
    const sweep = await push.sweepPushDeliveries(db(), {
      fetchImpl: fetch,
      nowUtcMs: NOW,
      sendEmail: async (mail) => void sent.push(mail),
    });
    expect(sweep).toEqual({ scanned: 1, delivered: 0, emailed: 1 });
    expect(sent[0]).toMatchObject({
      to: "ann@example.com",
      category: "reads",
      title: "Today in Emma in January: Chapter 3",
      data: { readId: "r1", chapterId: "c3" },
    });
  });
});

describe("notification settings, unsubscribe and push registration (api -> core -> D1)", () => {
  beforeEach(async () => {
    await wipe();
    await seedUser("ann");
  });
  const prefs = async () =>
    (await db().select().from(schema.profiles).where(eq(schema.profiles.id, "ann")))[0]
      .notificationPrefs;

  it("saves the daily time and email choices, and a field left out keeps what is stored", async () => {
    const full = await call("/me/notification-prefs", {
      method: "PATCH",
      user: "ann",
      body: {
        categories: { reads: true, reactions: true },
        emailCategories: { reads: false },
        emailCopies: true,
        dailyAt: "07:30",
        quietHours: { start: "22:00", end: "07:00" },
      },
    });
    expect(full.status).toBe(200);
    // An app that knows only categories and quiet hours.
    await call("/me/notification-prefs", {
      method: "PATCH",
      user: "ann",
      body: { categories: { reads: false }, quietHours: null },
    });
    expect(await prefs()).toEqual({
      // Kind by kind: the kind the app did not send keeps its switch.
      categories: { reads: false, reactions: true },
      emailCategories: { reads: false },
      emailCopies: true,
      dailyAt: "07:30",
      quietHours: null,
    });
    for (const body of [{ dailyAt: "25:00" }, { categories: { streak: true } }]) {
      const bad = await call("/me/notification-prefs", { method: "PATCH", user: "ann", body });
      expect(bad.status).toBe(422);
    }
  });

  it("one-click unsubscribe turns off that category's emails with no sign-in, and nothing else", async () => {
    const secret = (env as unknown as { EMAIL_LINK_SECRET: string }).EMAIL_LINK_SECRET;
    const token = await push.unsubscribeToken(secret, "ann", "club_replies");
    const res = await call(`/email/unsubscribe?token=${token}`, { method: "POST" });
    expect(res.status).toBe(200);
    expect(await prefs()).toEqual({ emailCategories: { club_replies: false } });

    // A changed token, another key's token and none at all are refused and change nothing.
    const forged = await push.unsubscribeToken("another-secret", "ann", "reads");
    for (const bad of [`${token}x`, forged, ""]) {
      const refused = await call(`/email/unsubscribe?token=${bad}`, { method: "POST" });
      expect(refused.status).toBe(404);
    }
    expect(await prefs()).toEqual({ emailCategories: { club_replies: false } });
    // The link only stops emails: a GET does nothing at all.
    expect((await call(`/email/unsubscribe?token=${token}`)).status).toBe(404);
  });

  it("registering a phone takes its token off any other account, and refuses what is not an Expo token", async () => {
    await seedUser("bea");
    const body = { token: "ExponentPushToken[shared-phone]", platform: "android" };
    await call("/push/register", { method: "POST", user: "ann", body });
    expect((await call("/push/register", { method: "POST", user: "bea", body })).status).toBe(201);
    const rows = await db().select().from(schema.pushTokens);
    expect(rows.map((r) => r.userId)).toEqual(["bea"]);
    const bad = await call("/push/register", {
      method: "POST",
      user: "ann",
      body: { token: "not-a-token", platform: "android" },
    });
    expect(bad.status).toBe(422);
    const gone = await call(`/push/${encodeURIComponent(body.token)}`, {
      method: "DELETE",
      user: "bea",
    });
    expect(gone.status).toBe(200);
    expect(await db().select().from(schema.pushTokens)).toHaveLength(0);
  });
});
