import { emit, notificationsRepo, planDelivery, push, reportNotices, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { DAY, db, seedUser, wipe } from "./test-api";

// 15:00 UTC, 10:00 in New York: outside quiet hours.
const DAYTIME = Date.UTC(2026, 0, 15, 15, 0, 0);

type Reader = {
  timezone?: string | null;
  prefs?: unknown;
  tokens: string[];
};

async function seedReader({ timezone, prefs, tokens }: Reader) {
  await seedUser("u1", "free", {
    timezone: timezone ?? "America/New_York",
    notificationPrefs: (prefs as never) ?? null,
  });
  for (const token of tokens)
    await db().insert(schema.pushTokens).values({ userId: "u1", token, platform: "ios" });
}

/** The reader, and one notification waiting to go out. */
async function seed({ notifType: type, ...reader }: Reader & { notifType: string }) {
  await seedReader(reader);
  const [n] = await db()
    .insert(schema.notifications)
    .values({ userId: "u1", type, title: "Hi", body: "there" })
    .returning();
  return n.id;
}

// Stub Expo: one ticket per message, in request order; a token containing "dead" is DeviceNotRegistered. A receipts request
// answers "ok" for each id, or the error named in `receiptErrors`.
function stubFetch(receiptErrors: Record<string, string> = {}): {
  fetchImpl: typeof fetch;
  calls: number;
} {
  const state = { calls: 0 };
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    state.calls++;
    const sent = JSON.parse(String(init?.body ?? "[]"));
    const data = url.endsWith("/getReceipts")
      ? Object.fromEntries(
          (sent as { ids: string[] }).ids.map((id) => [
            id,
            receiptErrors[id]
              ? { status: "error", details: { error: receiptErrors[id] } }
              : { status: "ok" },
          ]),
        )
      : (sent as Array<{ to: string }>).map((m) =>
          m.to.includes("dead")
            ? { status: "error", details: { error: "DeviceNotRegistered" } }
            : { status: "ok", id: `ticket-${m.to}` },
        );
    return new Response(JSON.stringify({ data }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return {
    fetchImpl,
    get calls() {
      return state.calls;
    },
  };
}

/** A mailer that records what it was handed, or fails with `error`. */
function stubMailer(error?: Error) {
  const sent: push.NotificationEmail[] = [];
  return {
    sent,
    sendEmail: async (mail: push.NotificationEmail) => {
      if (error) throw error;
      sent.push(mail);
    },
  };
}

const HOUR = 60 * 60 * 1000;
const row = async () => (await db().select().from(schema.notifications))[0];

describe("push delivery (core -> local D1, stub Expo)", () => {
  beforeEach(wipe);

  it("delivers to live tokens and prunes DeviceNotRegistered", async () => {
    const id = await seed({
      tokens: ["ExponentPushToken[live]", "ExponentPushToken[dead]"],
      notifType: "post_reply",
    });
    const stub = stubFetch();
    const res = await push.deliverPush(db(), { fetchImpl: stub.fetchImpl, nowUtcMs: DAYTIME }, id);
    expect(res).toMatchObject({ delivered: 1, pruned: 1, reason: "ok" });

    const remaining = await db()
      .select()
      .from(schema.pushTokens)
      .where(eq(schema.pushTokens.userId, "u1"));
    expect(remaining.map((t) => t.token)).toEqual(["ExponentPushToken[live]"]);
  });

  it("throws when Expo cannot be reached, so the sweep does not record the notification as pushed", async () => {
    const id = await seed({ tokens: ["ExponentPushToken[live]"], notifType: "post_reply" });
    const down = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    await expect(
      push.deliverPush(db(), { fetchImpl: down, nowUtcMs: DAYTIME }, id),
    ).rejects.toThrow("push not delivered");
    const sweep = await push.sweepPushDeliveries(db(), { fetchImpl: down, nowUtcMs: Date.now() });
    expect(sweep).toEqual({ scanned: 1, delivered: 0, emailed: 0 });
    expect((await row()).pushedAt).toBeNull();
  });

  it.each([
    [
      "category_off",
      { prefs: { categories: { club_replies: false } }, tokens: ["ExponentPushToken[x]"] },
    ],
    ["no_channel", { tokens: [] }],
  ])("sends nothing and reports %s", async (reason, opts) => {
    const id = await seed({ ...opts, notifType: "post_reply" });
    const stub = stubFetch();
    const res = await push.deliverPush(db(), { fetchImpl: stub.fetchImpl, nowUtcMs: DAYTIME }, id);
    expect(res.reason).toBe(reason);
    expect(res.delivered).toBe(0);
    expect(stub.calls).toBe(0);
  });

  it("holds a notification through quiet hours and sends it when they end, never dropping it", async () => {
    const now = Date.now() + 1000;
    // Quiet for the hour around now, in UTC.
    const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);
    const quietHours = { start: hhmm(now - 30 * 60_000), end: hhmm(now + 30 * 60_000) };
    await seed({
      timezone: "UTC",
      prefs: { quietHours },
      tokens: ["ExponentPushToken[x]"],
      notifType: "chapter_open",
    });
    const stub = stubFetch();
    const during = await push.sweepPushDeliveries(db(), {
      fetchImpl: stub.fetchImpl,
      nowUtcMs: now,
    });
    expect(during).toEqual({ scanned: 1, delivered: 0, emailed: 0 });
    expect(stub.calls).toBe(0);
    const held = await row();
    expect(held.pushedAt).toBeNull();
    const until = held.deliverAt?.getTime() ?? 0;
    expect(until).toBeGreaterThan(now);
    expect(until - now).toBeLessThanOrEqual(30 * 60_000);

    // Still held a minute before the end; sent at the end.
    const early = await push.sweepPushDeliveries(db(), {
      fetchImpl: stub.fetchImpl,
      nowUtcMs: until - 60_000,
    });
    expect(early.scanned).toBe(0);
    const after = await push.sweepPushDeliveries(db(), {
      fetchImpl: stub.fetchImpl,
      nowUtcMs: until,
    });
    expect(after).toEqual({ scanned: 1, delivered: 1, emailed: 0 });
    expect((await row()).pushedAt).not.toBeNull();
    // Settled: a later sweep finds nothing.
    const again = await push.sweepPushDeliveries(db(), {
      fetchImpl: stub.fetchImpl,
      nowUtcMs: until + 5 * 60_000,
    });
    expect(again.scanned).toBe(0);
  });

  it("gives up on a notification more than a day past its time", async () => {
    await seed({ tokens: ["ExponentPushToken[x]"], notifType: "post_reply" });
    const stub = stubFetch();
    const late = await push.sweepPushDeliveries(db(), {
      fetchImpl: stub.fetchImpl,
      nowUtcMs: Date.now() + 25 * HOUR,
    });
    expect(late.scanned).toBe(0);
    expect(stub.calls).toBe(0);
  });
});

describe("email copies (core -> local D1, stub mailer)", () => {
  beforeEach(wipe);
  const deps = (
    mailer: ReturnType<typeof stubMailer>,
    fetchImpl = stubFetch().fetchImpl,
    minutesOn = 0,
  ) => ({
    fetchImpl,
    nowUtcMs: Date.now() + minutesOn * 60_000,
    sendEmail: mailer.sendEmail,
  });

  it("emails a reader with no phone, once, with names and titles only", async () => {
    await seed({ tokens: [], notifType: "chapter_open" });
    const mailer = stubMailer();
    const sweep = await push.sweepPushDeliveries(db(), deps(mailer));
    expect(sweep).toEqual({ scanned: 1, delivered: 0, emailed: 1 });
    expect(mailer.sent).toEqual([
      {
        to: "u1@example.com",
        userId: "u1",
        type: "chapter_open",
        category: "reads",
        title: "Hi",
        body: "there",
        data: null,
      },
    ]);
    const sent = await row();
    expect(sent.emailedAt).not.toBeNull();
    expect(sent.pushedAt).not.toBeNull();
    await push.sweepPushDeliveries(db(), deps(mailer));
    expect(mailer.sent).toHaveLength(1);
  });

  it("a message's notice names who wrote and never what, once a quarter hour, and its email says no more", async () => {
    await seedReader({ tokens: [] });
    const at = Date.UTC(2026, 0, 15, 15, 0, 0);
    const from = { userId: "u2" };
    const note = { toUserId: "u1", fromName: "Ann", conversationId: "c1" };
    await emit(db(), "message.requested", from, { ...note, sentAtMs: at });
    await emit(db(), "message.requested", from, { ...note, sentAtMs: at + HOUR });
    for (const later of [0, 60_000, 16 * 60_000])
      await emit(db(), "message.sent", from, { ...note, sentAtMs: at + later });
    const rows = await db().select().from(schema.notifications);
    expect(rows.map((r) => [r.type, r.body]).sort()).toEqual([
      ["message", "Ann sent you a message."],
      ["message", "Ann sent you a message."],
      ["message_request", "Ann would like to message you."],
    ]);
    expect(rows.every((r) => (r.data as { conversationId: string }).conversationId === "c1")).toBe(
      true,
    );

    const mailer = stubMailer();
    await push.sweepPushDeliveries(db(), deps(mailer));
    expect(mailer.sent.map((m) => [m.category, m.body])).toContainEqual([
      "messages",
      "Ann would like to message you.",
    ]);
    // Turned off like any other kind, and held through quiet hours like any other.
    const plan = (prefs: object) =>
      planDelivery({
        notificationType: "message",
        prefs: prefs as never,
        timezone: "UTC",
        nowUtcMs: Date.UTC(2026, 0, 15, 23, 30),
        hasPushToken: true,
      }).action;
    expect(plan({ categories: { messages: false } })).toBe("skip");
    expect(plan({ quietHours: { start: "22:00", end: "07:00" } })).toBe("wait");
  });

  it("tells the admins of a report, never what was written, and a child safety one at once", async () => {
    await seedReader({ tokens: ["live"] });
    const at = Date.now();
    const report = {
      reporterId: "u1",
      targetId: "p1",
      reportedText: "the words",
      createdAt: new Date(at),
    };
    await db()
      .insert(schema.reports)
      .values([
        { ...report, id: "r1", targetType: "club_post", reason: "spam" },
        { ...report, id: "r2", targetType: "annotation", reason: "child_safety" },
      ]);
    const write = (now = at) => reportNotices.writeReportNotices(db(), ["u1@example.com"], now);
    expect(await write()).toBe(2);
    expect(await write()).toBe(0);
    const rows = await db().select().from(schema.notifications);
    expect(rows.map((r) => [r.type, r.body]).sort()).toEqual([
      ["report_received", "About a post in a club. Open the reports page to see it."],
      ["report_urgent", "About a note in a book. Open the reports page to see it."],
    ]);
    expect(JSON.stringify(rows)).not.toContain("the words");
    // One whose account was deleted before anyone was told waits as a copy, and is told of once too.
    const record = { targetType: "message", reason: "child_safety", reportedAt: at } as never;
    await db().insert(schema.reportCopies).values({ id: "r3", record });
    expect(await write()).toBe(1);
    expect(await write()).toBe(0);
    const [copied] = await db()
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.dedupeKey, "report:r3"));
    expect(copied).toMatchObject({
      type: "report_urgent",
      body: "About a message. Open the reports page to see it.",
    });
    // The two about a child are told again each day until they are answered, however old; the other is not.
    expect(await write(at + DAY)).toBe(2);
    expect(await write(at + DAY + 3_600_000)).toBe(0);
    expect(await write(at + 40 * DAY)).toBe(2);
    await db().update(schema.reports).set({ status: "dismissed" });
    await db().delete(schema.reportCopies);
    expect(await write(at + 41 * DAY)).toBe(0);
    const plan = (notificationType: string) =>
      planDelivery({
        notificationType,
        prefs: {
          categories: { club_admin: false },
          quietHours: { start: "22:00", end: "07:00" },
        } as never,
        timezone: "UTC",
        nowUtcMs: Date.UTC(2026, 0, 15, 23, 30),
        hasPushToken: true,
      });
    expect(plan("report_urgent")).toMatchObject({ action: "send", push: true, email: true });
    expect(plan("report_received").action).toBe("wait");
  });

  it("tells no one of what a live test account wrote, unless a child is at risk", async () => {
    await seedReader({ tokens: ["live"] });
    await seedUser("t1");
    await db()
      .update(schema.user)
      .set({ email: "e2e-plus@foxing.app" })
      .where(eq(schema.user.id, "t1"));
    const report = { reporterId: "t1", targetId: "p1", createdAt: new Date() };
    await db()
      .insert(schema.reports)
      .values([
        { ...report, id: "r1", targetType: "club_post", reason: "spam" },
        { ...report, id: "r2", targetType: "annotation", reason: "child_safety" },
      ]);
    expect(await reportNotices.writeReportNotices(db(), ["u1@example.com"], Date.now())).toBe(1);
    expect((await row())?.dedupeKey).toBe("report:r2");
  });

  it("sends no email to a reader with a phone unless they ask for copies", async () => {
    const id = await seed({ tokens: ["ExponentPushToken[x]"], notifType: "chapter_open" });
    const mailer = stubMailer();
    expect(await push.deliverPush(db(), deps(mailer), id)).toMatchObject({
      delivered: 1,
      emailed: false,
    });
    await db()
      .update(schema.profiles)
      .set({ notificationPrefs: { emailCopies: true } });
    expect(await push.deliverPush(db(), deps(mailer), id)).toMatchObject({
      delivered: 1,
      emailed: true,
    });
    expect(mailer.sent).toHaveLength(1);
  });

  it("an unsubscribed category is not emailed, but a payment problem always is", async () => {
    const prefs = { emailCategories: { reads: false } };
    const quiet = await seed({ tokens: [], prefs, notifType: "chapter_open" });
    const mailer = stubMailer();
    expect((await push.deliverPush(db(), deps(mailer), quiet)).reason).toBe("no_channel");
    const [money] = await db()
      .insert(schema.notifications)
      .values({ userId: "u1", type: "payment_problem", title: "A payment did not go through" })
      .returning();
    expect(await push.deliverPush(db(), deps(mailer), money.id)).toMatchObject({ emailed: true });
    expect(mailer.sent.map((m) => m.type)).toEqual(["payment_problem"]);
  });

  it("emails a reader whose phones are all gone, and keeps their other choices when one is turned off", async () => {
    await seed({ tokens: ["dead-1"], notifType: "chapter_open", prefs: { quietHours: null } });
    const mailer = stubMailer();
    expect(await push.sweepPushDeliveries(db(), deps(mailer))).toMatchObject({ emailed: 1 });
    expect(await db().select().from(schema.pushTokens)).toEqual([]);

    await push.setEmailCategory(db(), "u1", "follows", false);
    await push.setEmailCategory(db(), "u1", "reads", true);
    const [{ notificationPrefs }] = await db().select().from(schema.profiles);
    expect(notificationPrefs).toEqual({
      quietHours: null,
      emailCategories: { follows: false, reads: true },
    });
  });

  it("an email that fails is tried again a quarter of an hour on; a suppressed address is given up", async () => {
    await seed({ tokens: [], notifType: "chapter_open" });
    const failing = stubMailer(new Error("E_DAILY_LIMIT_EXCEEDED"));
    await push.sweepPushDeliveries(db(), deps(failing));
    expect((await row()).pushedAt).toBeNull();
    const working = stubMailer();
    // Held back, so a mailer that is down is not asked again every five minutes.
    expect((await push.sweepPushDeliveries(db(), deps(working))).scanned).toBe(0);
    const later = deps(working, undefined, 16);
    expect((await push.sweepPushDeliveries(db(), later)).emailed).toBe(1);

    await db().update(schema.notifications).set({ pushedAt: null, emailedAt: null });
    await push.sweepPushDeliveries(db(), {
      ...deps(failing, undefined, 16),
      isUndeliverable: () => true,
    });
    expect((await row()).pushedAt).not.toBeNull();
  });

  it("when the push then fails, the retry does not email a second time", async () => {
    await seed({
      tokens: ["ExponentPushToken[x]"],
      prefs: { emailCopies: true },
      notifType: "chapter_open",
    });
    const mailer = stubMailer();
    const down = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    await push.sweepPushDeliveries(db(), deps(mailer, down));
    expect(mailer.sent).toHaveLength(1);
    expect((await row()).pushedAt).toBeNull();
    const retry = await push.sweepPushDeliveries(db(), deps(mailer, undefined, 16));
    expect(retry).toEqual({ scanned: 1, delivered: 1, emailed: 0 });
    expect(mailer.sent).toHaveLength(1);
  });

  it("a row another sweep has taken is not sent again", async () => {
    await seed({ tokens: [], notifType: "chapter_open" });
    const mailer = stubMailer();
    const { id } = await row();
    expect(await notificationsRepo.claim(db(), id, Date.now())).toBe(true);
    expect(await notificationsRepo.claim(db(), id, Date.now())).toBe(false);
    await push.sweepPushDeliveries(db(), deps(mailer));
    expect(mailer.sent).toHaveLength(0);
  });
});

describe("push receipts (core -> local D1, stub Expo)", () => {
  beforeEach(wipe);

  it("keeps each ticket, and 15 minutes on deletes the token a receipt says is gone", async () => {
    const now = Date.now();
    const id = await seed({
      tokens: ["ExponentPushToken[kept]", "ExponentPushToken[gone]"],
      notifType: "post_reply",
    });
    await push.deliverPush(db(), { fetchImpl: stubFetch().fetchImpl, nowUtcMs: now }, id);
    expect(await db().select().from(schema.pushTickets)).toHaveLength(2);

    const receipts = stubFetch({ "ticket-ExponentPushToken[gone]": "DeviceNotRegistered" });
    const tooSoon = await push.sweepPushReceipts(db(), {
      fetchImpl: receipts.fetchImpl,
      nowUtcMs: now + 10 * 60_000,
    });
    expect(tooSoon).toEqual({ checked: 0, pruned: 0, errors: 0 });
    expect(receipts.calls).toBe(0);

    const ready = await push.sweepPushReceipts(db(), {
      fetchImpl: receipts.fetchImpl,
      nowUtcMs: now + 16 * 60_000,
    });
    expect(ready).toEqual({ checked: 2, pruned: 1, errors: 0 });
    const tokens = await db().select().from(schema.pushTokens);
    expect(tokens.map((t) => t.token)).toEqual(["ExponentPushToken[kept]"]);
    expect(await db().select().from(schema.pushTickets)).toHaveLength(0);
  });

  it("counts a credential fault without deleting the token, and drops tickets past a day unread", async () => {
    const now = Date.now();
    const id = await seed({ tokens: ["ExponentPushToken[a]"], notifType: "post_reply" });
    await push.deliverPush(db(), { fetchImpl: stubFetch().fetchImpl, nowUtcMs: now }, id);
    const bad = stubFetch({ "ticket-ExponentPushToken[a]": "InvalidCredentials" });
    expect(
      await push.sweepPushReceipts(db(), { fetchImpl: bad.fetchImpl, nowUtcMs: now + HOUR }),
    ).toEqual({ checked: 1, pruned: 0, errors: 1 });
    expect(await db().select().from(schema.pushTokens)).toHaveLength(1);

    await push.deliverPush(db(), { fetchImpl: stubFetch().fetchImpl, nowUtcMs: now }, id);
    const stale = stubFetch();
    await push.sweepPushReceipts(db(), { fetchImpl: stale.fetchImpl, nowUtcMs: now + 25 * HOUR });
    expect(stale.calls).toBe(0);
    expect(await db().select().from(schema.pushTickets)).toHaveLength(0);
  });
});
