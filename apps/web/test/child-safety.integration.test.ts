import { env } from "cloudflare:test";
import {
  companion,
  deleteAccount,
  exportAccount,
  keptRecordsRepo,
  postPhotos,
  reportCopiesRepo,
  schema,
} from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, noMoney, seedBook, seedUser, testApi, db, wipe } from "./test-api";

// The model stands in as: a child is at risk in whatever says MEET, and nothing else is held.
const screening: companion.StructuredCaller = async (args) => ({
  value: String(args.messages[0]?.content).includes("MEET")
    ? { harm: "child_safety" }
    : { harm: "none" },
  usage: companion.emptyUsage(),
});
const app = testApi({
  resolveStructuredCaller: () => screening,
  checkAdminAccess: async () => true,
});
const call = (path: string, req?: Parameters<typeof callApi>[2]) => callApi(app, path, req);
const report = (user: string, reason: string, note?: string) =>
  call("/reports", {
    method: "POST",
    user,
    body: { targetType: "club_post", targetId: "p1", reason, note },
  });
const reports = () => db().select().from(schema.reports);
const post = async (id: string) =>
  (await db().select().from(schema.clubPosts).where(eq(schema.clubPosts.id, id)))[0];
const forLeader = async () =>
  (
    (await (await call("/reads/c1/reports", { user: "ana" })).json()) as {
      reports: { id: string; reason: string }[];
    }
  ).reports;
const leaderAnswers = (id: string, action: string) =>
  call(`/reads/c1/reports/${id}`, { method: "POST", user: "ana", body: { action } });
const adminAnswers = (id: string, body: unknown) =>
  call(`/admin/reports/${id}`, { method: "POST", user: "admin", body });
const heldPost = async () => {
  const res = await call("/threads/t1/posts", {
    method: "POST",
    user: "bob",
    body: { content: "MEET me" },
  });
  return ((await res.json()) as { post: { id: string } }).post.id;
};
const erase = (user: string) => deleteAccount(db(), user, {}, noMoney(), []);

describe("child safety reports", () => {
  beforeEach(async () => {
    await wipe();
    const d = db();
    await seedBook("b1");
    for (const id of ["ana", "bob", "cy", "admin"])
      await seedUser(id, "free", { shareConsentAt: new Date() });
    await d.insert(schema.clubs).values({
      id: "c1",
      name: "The read",
      creatorId: "ana",
      currentBookId: "b1",
      publishedAt: new Date(),
    });
    for (const [userId, role] of [
      ["ana", "owner"],
      ["bob", "member"],
      ["cy", "member"],
    ])
      await d.insert(schema.clubMembers).values({ clubId: "c1", userId, role });
    await d
      .insert(schema.clubThreads)
      .values({ id: "t1", clubId: "c1", authorId: "ana", title: "Talk" });
    await d.insert(schema.clubPosts).values({
      id: "p1",
      threadId: "t1",
      authorId: "bob",
      content: "from bob",
      imageKey: "post-photos/bob/one",
    });
  });

  it("goes to the admin alone, and stays open when a leader answers another report of the post", async () => {
    // Someone who first called it spam can still say a child is at risk.
    expect((await report("cy", "spam")).status).toBe(201);
    expect((await report("cy", "child_safety", "please look")).status).toBe(201);
    const seen = await forLeader();
    expect(seen.map((r) => r.reason)).toEqual(["spam"]);
    const secret = (await reports()).find((r) => r.reason === "child_safety");
    expect((await leaderAnswers(String(secret?.id), "dismiss")).status).toBe(404);

    expect((await leaderAnswers(seen[0].id, "remove")).status).toBe(200);
    expect((await reports()).map((r) => [r.reason, r.status]).sort()).toEqual([
      ["child_safety", "open"],
      ["spam", "actioned"],
    ]);
  });

  it("puts a child at risk first in the admin's list, in the words that were reported", async () => {
    await report("ana", "spam");
    await report("cy", "child_safety");
    await db()
      .update(schema.clubPosts)
      .set({ content: "nothing to see" })
      .where(eq(schema.clubPosts.id, "p1"));
    const { items } = (await (await call("/admin/reports", { user: "admin" })).json()) as {
      items: { reason: string; content: string }[];
    };
    expect(items.map((i) => [i.reason, i.content])).toEqual([
      ["child_safety", "from bob"],
      ["spam", "from bob"],
    ]);
  });

  it("lets neither a leader nor the writer close what the check held, and keeps words edited away", async () => {
    const id = await heldPost();
    expect(await forLeader()).toEqual([]);
    // A report from before the hold, answered by the leader, does not let the piece through.
    await db().insert(schema.reports).values({
      id: "old",
      reporterId: "cy",
      reportedUserId: "bob",
      targetType: "club_post",
      targetId: id,
      reason: "spam",
      clubId: "c1",
    });
    expect((await leaderAnswers("old", "dismiss")).status).toBe(200);
    expect((await post(id)).heldAt).not.toBeNull();

    const edit = { method: "PATCH", user: "bob", body: { content: "Hello there" } };
    expect((await call(`/posts/${id}`, edit)).status).toBe(200);
    expect((await call(`/posts/${id}`, { method: "DELETE", user: "bob" })).status).toBe(200);
    const held = (await reports()).find((r) => r.reason === "child_safety");
    expect(held?.status).toBe("open");
    expect(held?.reportedText).toBe("Hello there\n\nBefore an edit: MEET me");
    // The writer's own export does not say it was reported.
    expect(JSON.stringify((await exportAccount(db(), "bob")).reports)).not.toContain(
      "child_safety",
    );

    expect((await adminAnswers(String(held?.id), { status: "dismissed" })).status).toBe(200);
    expect((await post(id)).heldAt).toBeNull();
  });

  it("keeps a report sent to NCMEC for one year, whoever is deleted, and its picture with it", async () => {
    await env.MEDIA.put("post-photos/bob/one", "picture");
    await report("cy", "child_safety", "please look");
    const [{ id }] = await reports();
    // The admin sees the reported picture, from the report now and from the record once it is sent.
    const picture = async (user: string, of = id) => call(`/admin/reports/${of}/photo`, { user });
    expect(await (await picture("admin")).text()).toBe("picture");
    expect((await picture("admin", "nothing")).status).toBe(404);
    expect((await adminAnswers(id, { status: "sent" })).status).toBe(422);
    const seen = new Date(1_800_000_000_000);
    await db().insert(schema.session).values({
      id: "s-bob",
      token: "t-bob",
      userId: "bob",
      ipAddress: "198.51.100.7",
      expiresAt: seen,
      createdAt: seen,
      updatedAt: seen,
    });
    expect((await adminAnswers(id, { status: "sent", reference: " 12345 " })).status).toBe(200);
    expect((await adminAnswers(id, { status: "sent", reference: "12345" })).status).toBe(404);
    expect((await post("p1")).isRemoved).toBe(true);
    expect((await picture("admin")).status).toBe(200);

    await erase("cy");
    await erase("bob");
    expect(await reports()).toEqual([]);
    const [copy] = await reportCopiesRepo.listCopies(db());
    expect(copy).toMatchObject({
      id,
      sentReference: "12345",
      record: {
        targetType: "club_post",
        text: "from bob",
        note: "please look",
        read: "The read",
        image: "post-photos/bob/one",
        reporter: { id: "cy", username: "cy" },
        reported: { id: "bob", username: "bob" },
      },
    });
    expect(copy.record.reported?.email).toContain("bob");
    expect(copy.record.reported).toMatchObject({ ip: "198.51.100.7", ipAt: seen.getTime() });
    const yearOn = new Date(copy.sentAt as Date);
    yearOn.setUTCFullYear(yearOn.getUTCFullYear() + 1);
    expect(copy.keepUntil).toEqual(yearOn);

    const later = Date.now() + 48 * 3_600_000;
    expect(await postPhotos.sweepPostPhotos(db(), env.MEDIA, later)).toBe(0);
    const until = (copy.keepUntil as Date).getTime();
    await keptRecordsRepo.sweepRecords(db(), new Date(until - 1000));
    expect(await reportCopiesRepo.listCopies(db())).toHaveLength(1);
    // Kept for a court past its year, then let go.
    const kept = (on: boolean) =>
      call(`/admin/kept/${id}`, { method: "PUT", user: "admin", body: { on } });
    expect((await kept(true)).status).toBe(200);
    await keptRecordsRepo.sweepRecords(db(), new Date(until + 1000));
    expect(await reportCopiesRepo.listCopies(db())).toHaveLength(1);
    expect((await kept(false)).status).toBe(200);
    expect((await kept(false)).status).toBe(404);
    await keptRecordsRepo.sweepRecords(db(), new Date(until + 1000));
    expect(await reportCopiesRepo.listCopies(db())).toEqual([]);
    expect(await postPhotos.sweepPostPhotos(db(), env.MEDIA, later)).toBe(1);
  });

  it("still waits for an admin when an account in it is deleted before anyone answered", async () => {
    await heldPost();
    await report("cy", "child_safety");
    await erase("bob");
    expect(await reports()).toEqual([]);
    const waiting = await reportCopiesRepo.listCopies(db());
    expect(waiting.map((c) => [c.record.text, c.sentAt]).sort()).toEqual([
      ["MEET me", null],
      ["from bob", null],
    ]);

    const of = (text: string) => String(waiting.find((c) => c.record.text === text)?.id);
    expect((await adminAnswers(of("from bob"), { status: "dismissed" })).status).toBe(200);
    expect((await adminAnswers(of("MEET me"), { status: "sent", reference: "9" })).status).toBe(
      200,
    );
    expect(await reportCopiesRepo.listCopies(db())).toMatchObject([{ sentReference: "9" }]);
    // A record already sent is not dropped by a later answer.
    expect((await adminAnswers(of("MEET me"), { status: "dismissed" })).status).toBe(404);
  });
});
