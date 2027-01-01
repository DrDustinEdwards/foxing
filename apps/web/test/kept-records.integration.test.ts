// How long reports are kept, and what an admin can hold back (core repositories/kept-records.ts).
import {
  deleteAccount,
  keptRecordsRepo,
  reportCopiesRepo,
  schema,
  reportNotices,
  safetyRepo,
} from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, DAY, db, noMoney, seedUser, testApi, wipe } from "./test-api";

const now = new Date(Date.UTC(2027, 5, 1));
const ago = (days: number) => new Date(now.getTime() - days * DAY);
const sweep = () => keptRecordsRepo.sweepRecords(db(), now);
const left = async () => (await db().select().from(schema.reports)).map((r) => r.id).sort();
const app = testApi({ checkAdminAccess: async () => true });
const keep = (id: string, on: boolean, user = "admin") =>
  callApi(app, `/admin/kept/${id}`, { method: "PUT", user, body: { on } });

type Report = Partial<typeof schema.reports.$inferInsert> & { id: string };
const report = (values: Report) =>
  db()
    .insert(schema.reports)
    .values({
      reporterId: "ann",
      reportedUserId: "bob",
      targetType: "profile",
      targetId: "bob",
      reason: "spam",
      createdAt: ago(900),
      ...values,
    });

beforeEach(async () => {
  await wipe();
  for (const id of ["ann", "bob", "admin"]) await seedUser(id);
});

describe("reports", () => {
  it("go one year after their answer, and never while one waits or an admin keeps it", async () => {
    await report({ id: "answered_long_ago", status: "actioned", handledAt: ago(366) });
    await report({ id: "answered_lately", status: "dismissed", handledAt: ago(364) });
    await report({ id: "answered_undated", status: "actioned" });
    await report({ id: "waiting" });
    await report({ id: "waiting_child", reason: "child_safety" });
    await report({ id: "for_a_court", status: "actioned", handledAt: ago(800) });
    expect((await keep("for_a_court", true)).status).toBe(200);
    expect((await keep("nothing", true)).status).toBe(404);
    expect((await keep("answered_lately", true, "ann")).status).toBe(403);
    await sweep();
    expect(await left()).toEqual(["answered_lately", "for_a_court", "waiting", "waiting_child"]);
    expect((await keep("for_a_court", false)).status).toBe(200);
    await sweep();
    expect(await left()).toEqual(["answered_lately", "waiting", "waiting_child"]);
  });

  it("about someone go with their account once answered, as a copy where an admin keeps one; one still waiting stays, without their name", async () => {
    await report({ id: "answered", status: "actioned", handledAt: ago(1) });
    await report({ id: "for_a_court", status: "actioned", handledAt: ago(1) });
    await report({ id: "waiting" });
    await report({ id: "waiting_kept" });
    await report({
      id: "about_ann",
      reporterId: "admin",
      reportedUserId: "ann",
      status: "actioned",
      handledAt: ago(1),
    });
    await keep("for_a_court", true);
    await keep("waiting_kept", true);
    await deleteAccount(db(), "bob", {}, noMoney(), []);
    expect(await left()).toEqual(["about_ann", "waiting", "waiting_kept"]);
    await sweep();
    const reported = { id: "bob", email: "bob@example.com" };
    const copies = async () =>
      (await reportCopiesRepo.listCopies(db())).sort((a, b) => a.id.localeCompare(b.id));
    expect(await copies()).toMatchObject([
      { id: "for_a_court", record: { reported, reporter: { id: "ann" } } },
      { id: "waiting_kept", sentAt: null, record: { reported } },
    ]);
    // Sent to the child safety center after all: the copy that names them is the one that is kept.
    expect(await safetyRepo.sentReport(db(), "waiting_kept", "123", "admin")).toBe(true);
    expect((await copies())[1]).toMatchObject({ sentReference: "123", record: { reported } });
    const [waiting] = await db()
      .select()
      .from(schema.reports)
      .where(eq(schema.reports.id, "waiting"));
    expect(waiting.reportedUserId).toBeNull();
  });

  it("a child safety report an admin keeps is still there after its account is deleted and its copy dismissed", async () => {
    await report({ id: "held", reason: "child_safety", note: "for the police" });
    await report({ id: "not_held", reason: "child_safety" });
    await keep("held", true);
    await deleteAccount(db(), "bob", {}, noMoney(), []);
    expect(await safetyRepo.closeReport(db(), "held", "dismissed", "admin")).toEqual({
      released: null,
    });
    expect(await safetyRepo.closeReport(db(), "not_held", "dismissed", "admin")).toEqual({
      released: null,
    });
    await keptRecordsRepo.sweepRecords(db(), new Date(Date.now() + 900 * DAY));
    const copies = await reportCopiesRepo.listCopies(db());
    expect(copies).toMatchObject([{ id: "held", record: { note: "for the police" } }]);
    // Answered, so it is not offered again.
    expect(copies[0].keepUntil).not.toBeNull();
    expect(await reportCopiesRepo.dropCopy(db(), "held")).toBe(false);
  });

  it("an admin keeps outlive the account that made them, until they are let go", async () => {
    await report({ id: "for_a_court", status: "actioned", handledAt: ago(1), note: "look" });
    await report({ id: "still_open" });
    await report({ id: "not_kept", status: "actioned", handledAt: ago(1) });
    await keep("for_a_court", true);
    await keep("still_open", true);
    await deleteAccount(db(), "ann", {}, noMoney(), []);
    expect(await left()).toEqual([]);
    await keptRecordsRepo.sweepRecords(db(), new Date(Date.now() + 900 * DAY));
    const copies = async () =>
      (await reportCopiesRepo.listCopies(db())).sort((a, b) => a.id.localeCompare(b.id));
    expect(await copies()).toMatchObject([
      { id: "for_a_court", record: { note: "look", reporter: { id: "ann" } } },
      { id: "still_open", record: { reported: { id: "bob" } } },
    ]);
    // Neither waits for an answer, so neither can be dropped by one or is told as new.
    expect(await reportCopiesRepo.dropCopy(db(), "for_a_court")).toBe(false);
    expect(
      await reportNotices.writeReportNotices(db(), ["admin@example.com"], [], Date.now()),
    ).toBe(0);
    await keep("for_a_court", false);
    await keptRecordsRepo.sweepRecords(db(), new Date(Date.now() + DAY));
    expect(await copies()).toMatchObject([{ id: "still_open" }]);
  });
});
