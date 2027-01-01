import type * as W from "@foxing/types";
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { adminRepo, schema } from "@foxing/core";
import { desc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../workers/app";
import { callApi, db, seedBook, seedUser, testApi, wipe } from "./test-api";

// The admin surface is gated on ADMIN_EMAIL and CO_OWNER_EMAILS (vitest.config.ts) and every mutation is audited.
// The x-test-user stub stands in for the Better Auth session.
const api = testApi({ checkAdminAccess: async () => true });

const post = (path: string, user: string, body: unknown) =>
  callApi(api, path, { method: "POST", user, body });

describe("admin write surface gate + audit log", () => {
  beforeEach(async () => {
    await wipe();
    await seedUser("admin");
    await seedUser("reader");
  });

  it("lets ADMIN_EMAIL and CO_OWNER_EMAILS alone decide, in any case, and unset admits nobody", async () => {
    const asUser = (user: string, ADMIN_EMAIL: string, CO_OWNER_EMAILS = "") =>
      api.fetch(
        new Request("https://test.local/admin/users", { headers: { "x-test-user": user } }),
        { ...env, ADMIN_EMAIL, CO_OWNER_EMAILS } as never,
      );
    expect((await asUser("reader", " Reader@Example.com ")).status).toBe(200);
    expect((await asUser("admin", " Reader@Example.com ")).status).toBe(403);
    expect((await asUser("admin", "")).status).toBe(403);
    expect((await asUser("admin", "", "admin@example.com")).status).toBe(403);
    expect((await asUser("reader", "admin@example.com", " Reader@Example.com")).status).toBe(200);
  });

  it("refuses anonymous (401), an admin Access did not sign for (403) and a non-admin (403), writing nothing", async () => {
    const body = { title: "Hi", body: "There" };
    const send = (user?: string, through = api) =>
      callApi(through, "/admin/announcements", { method: "POST", user, body });
    expect((await send()).status).toBe(401);
    const noAccess = testApi({ checkAdminAccess: async () => false });
    expect((await send("admin", noAccess)).status).toBe(403);
    expect((await send("reader")).status).toBe(403);
    expect(await db().select().from(schema.announcements)).toHaveLength(0);

    const suspend = await post("/admin/users/reader/suspend", "reader", { suspended: true });
    expect(suspend.status).toBe(403);
    const [row] = await db().select().from(schema.profiles).where(eq(schema.profiles.id, "reader"));
    expect(row.isSuspended).toBe(false);
  });

  it("serves an admin read and refuses a reader and an anonymous caller on it", async () => {
    const get = (user?: string) => callApi(api, "/admin/users/reader", { user });
    const asAdmin = await get("admin");
    expect(asAdmin.status).toBe(200);
    const body = (await asAdmin.json()) as { user: { id: string }; activity: unknown };
    expect(body.user.id).toBe("reader");
    expect(body.activity).toBeTruthy();
    expect((await get("reader")).status).toBe(403);
    expect((await get()).status).toBe(401);
  });

  it("lets only an admin withdraw a release, closing it for everyone, and records it", async () => {
    await db().insert(schema.books).values({
      id: "rel",
      slug: "r_abcdefghijklmn",
      title: "The Salt Road",
      author: "Ada Writer",
      language: "en",
      source: "release",
      sourceType: "release",
      addedBy: "reader",
    });
    const withdrawn = async () =>
      (await db().select().from(schema.books).where(eq(schema.books.id, "rel")))[0].withdrawnBy;

    expect((await post("/admin/releases/rel/withdraw", "reader", {})).status).toBe(403);
    expect(await withdrawn()).toBeNull();
    expect((await post("/admin/releases/none/withdraw", "admin", {})).status).toBe(404);

    // The first request only previews; the token it answers with performs it.
    const reason = "Rights complaint.";
    const preview = await post("/admin/releases/rel/withdraw", "admin", { reason });
    expect(preview.status).toBe(200);
    expect(await withdrawn()).toBeNull();
    const body = (await preview.json()) as Preview;
    expect(body.preview.summary).toContain("The Salt Road");
    // A token is for the reason it was previewed with, since the audit log keeps the reason.
    const other = (await (
      await post("/admin/releases/rel/withdraw", "admin", { reason: "Another." })
    ).json()) as Preview;
    const swapped = { reason, confirm: other.confirm.token };
    expect((await post("/admin/releases/rel/withdraw", "admin", swapped)).status).toBe(403);
    expect(await withdrawn()).toBeNull();
    const res = await post("/admin/releases/rel/withdraw", "admin", {
      reason,
      confirm: body.confirm.token,
    });
    expect(res.status).toBe(200);
    expect(await withdrawn()).toBe("admin");
    const [audit] = await db()
      .select()
      .from(schema.adminAuditLog)
      .orderBy(desc(schema.adminAuditLog.performedAt))
      .limit(1);
    expect(audit.action).toBe("release.withdraw");
    expect(audit.params).toMatchObject({ id: "rel", reason });
    expect(audit.actor).toBe("admin");
  });

  it("lets an admin create an announcement and records the audit log", async () => {
    const res = await post("/admin/announcements", "admin", {
      title: "Maintenance window",
      body: "The reader is briefly offline tonight.",
    });
    expect(res.status).toBe(201);
    const created = (await res.json()) as { id: string };
    expect(created.id).toBeTruthy();
    const rows = await db().select().from(schema.announcements);
    expect(rows).toHaveLength(1);
    expect(rows[0].createdBy).toBe("admin");

    const [audit] = await db()
      .select()
      .from(schema.adminAuditLog)
      .orderBy(desc(schema.adminAuditLog.performedAt))
      .limit(1);
    expect(audit.action).toBe("announcement.create");
    expect(audit.actor).toBe("admin");
  });

  it("reports a change that was made when only the audit row could not be written", async () => {
    await env.DB.exec(
      "CREATE TRIGGER no_audit BEFORE INSERT ON admin_audit_log BEGIN SELECT RAISE(ABORT, 'full'); END",
    );
    const res = await post("/admin/announcements", "admin", { title: "Kept", body: "Once." });
    await env.DB.exec("DROP TRIGGER no_audit");
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ audited: false });
    expect(await db().select().from(schema.announcements)).toHaveLength(1);
  });

  it("shows readers the newest active announcement of each placement, inside its dates", async () => {
    const day = 86_400_000;
    const make = (title: string, extra: object) =>
      post("/admin/announcements", "admin", { title, body: "Words.", isActive: true, ...extra });
    await make("Old banner", { placement: "banner" });
    await db()
      .update(schema.announcements)
      .set({ createdAt: new Date(0) });
    await make("New banner", { placement: "banner", linkUrl: "https://foxing.app/features" });
    await make("Later", { placement: "home", startsAt: Date.now() + day });
    await make("Over", { placement: "home", endsAt: Date.now() - day });
    await make("Draft", { placement: "home", isActive: false });
    await make("Now", {
      placement: "journal",
      startsAt: Date.now() - day,
      endsAt: Date.now() + day,
    });
    // The admin's list has the ones switched on first, so one still showing is never past its end.
    const listed = (await adminRepo.listAnnouncements(db())).map((a) => a.isActive);
    expect(listed).toEqual([...listed].sort((a, b) => Number(b) - Number(a)));
    expect(listed.at(-1)).toBe(false);
    const shown = (await (await callApi(api, "/announcements")).json()) as W.Announcement[];
    expect(shown.map((a) => [a.placement, a.title]).sort()).toEqual([
      ["banner", "New banner"],
      ["journal", "Now"],
    ]);
  });

  it("changes and takes down an announcement, and says when there is none", async () => {
    await post("/admin/announcements", "admin", { title: "Tonight", body: "Offline." });
    const [{ id }] = await db().select().from(schema.announcements);
    const send = (method: string, of: string, body?: unknown) =>
      callApi(api, `/admin/announcements/${of}`, { method, user: "admin", body });
    expect((await send("PATCH", "gone", { title: "x" })).status).toBe(404);
    expect((await send("DELETE", "gone")).status).toBe(404);
    expect((await send("PATCH", id, {})).status).toBe(422);
    // A blank title, or an end before the start, is refused.
    expect((await send("PATCH", id, { title: "  " })).status).toBe(422);
    const now = Date.now();
    expect((await send("PATCH", id, { startsAt: now, endsAt: now - 1 })).status).toBe(422);
    // So is one date sent alone that falls on the wrong side of the stored one.
    expect((await send("PATCH", id, { startsAt: now })).status).toBe(200);
    expect((await send("PATCH", id, { endsAt: now - 1 })).status).toBe(422);
    expect((await send("PATCH", id, { endsAt: now + 1 })).status).toBe(200);
    expect((await send("PATCH", id, { title: "Tomorrow" })).status).toBe(200);
    expect(await db().select().from(schema.announcements)).toMatchObject([
      { title: "Tomorrow", body: "Offline." },
    ]);
    expect((await send("DELETE", id)).status).toBe(200);
    expect(await db().select().from(schema.announcements)).toEqual([]);
    expect(await auditRows("announcement.update")).toHaveLength(3);
    expect(await auditRows("announcement.delete")).toHaveLength(1);
  });

  it("sends a notice to every reader, or to the one named, without a push or an email waiting", async () => {
    const notices = () => db().select().from(schema.notifications);
    const notice = { title: "New shelves", body: "Come and see." };
    const all = "/admin/notifications/broadcast";
    expect((await post(all, "reader", notice)).status).toBe(403);
    expect((await post("/admin/users/gone/notify", "admin", notice)).status).toBe(404);
    expect(await notices()).toEqual([]);

    const { preview, confirm } = (await (await post(all, "admin", notice)).json()) as Preview;
    expect(preview.summary).toContain("(2)");
    expect(await notices()).toEqual([]);
    const other = { ...notice, title: "Other words", confirm: confirm.token };
    expect((await post(all, "admin", other)).status).toBe(403);
    const sent = await post(all, "admin", { ...notice, confirm: confirm.token });
    expect(await sent.json()).toMatchObject({ recipients: 2 });
    expect((await notices()).map((n) => n.userId).sort()).toEqual(["admin", "reader"]);
    expect((await auditRows("notification.broadcast"))[0].actor).toBe("admin");
    expect((await post("/admin/users/reader/notify", "admin", notice)).status).toBe(200);
    expect(await notices()).toHaveLength(3);
    expect((await notices()).every((n) => n.pushedAt)).toBe(true);
  });

  it("verifies a club, and takes it back, for an admin alone", async () => {
    await db().delete(schema.clubs);
    await db()
      .insert(schema.clubs)
      .values([
        { id: "c1", name: "C", creatorId: "reader" },
        { id: "f1", name: "A book's talk page", creatorId: "admin", isForum: true },
      ]);
    const verified = async () =>
      (await db().select().from(schema.clubs).where(eq(schema.clubs.id, "c1")))[0].isVerified;
    // A book's talk page is a row here too, and no club.
    const listed = await callApi(api, "/admin/clubs", { user: "admin" });
    expect(((await listed.json()) as Page<{ id: string }>).items.map((c) => c.id)).toEqual(["c1"]);
    expect((await post("/admin/clubs/c1/verify", "reader", { on: true })).status).toBe(403);
    expect((await post("/admin/clubs/gone/verify", "admin", { on: true })).status).toBe(404);
    expect((await post("/admin/clubs/f1/verify", "admin", { on: true })).status).toBe(404);
    expect(await verified()).toBe(false);
    expect((await post("/admin/clubs/c1/verify", "admin", { on: true })).status).toBe(200);
    expect(await verified()).toBe(true);
    expect((await post("/admin/clubs/c1/verify", "admin", { on: false })).status).toBe(200);
    expect(await verified()).toBe(false);
    expect((await auditRows("club.verify"))[0].actor).toBe("admin");
    expect(await auditRows("club.unverify")).toHaveLength(1);
  });

  it("never suspends an admin, and leaves a suspended reader the ways out", async () => {
    expect((await post("/admin/users/admin/suspend", "admin", { suspended: true })).status).toBe(
      403,
    );
    await db()
      .update(schema.profiles)
      .set({ isSuspended: true })
      .where(eq(schema.profiles.id, "reader"));
    const as = (method: string, path: string, body?: unknown) =>
      callApi(api, path, { method, user: "reader", body });
    expect((await as("POST", "/lists", { title: "Mine" })).status).toBe(403);
    expect((await as("POST", "/blocks/admin")).status).toBe(201);
    // Signing out of a phone takes its push token off the account.
    expect((await as("DELETE", "/push/ExponentPushToken[abc]")).status).toBe(200);
    expect((await as("DELETE", "/account", { confirm: "DELETE" })).status).toBe(204);
  });
});

// Role changes are preview then perform: the first request returns a single-use token and only a second request
// carrying it writes.
type Preview = {
  preview: {
    target: { id: string; username: string };
    kind: string;
    from: boolean | string;
    to: boolean | string;
    summary: string;
  };
  confirm: { token: string; expiresAt: string };
};

async function profileOf(id: string) {
  const [row] = await db().select().from(schema.profiles).where(eq(schema.profiles.id, id));
  return row;
}

async function auditRows(action: string) {
  return db().select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.action, action));
}

const tierOf = async (id: string) => (await profileOf(id)).subscriptionTier;

async function previewPlus(target: string, actor = "admin"): Promise<string> {
  const res = await post(`/admin/users/${target}/tier`, actor, { tier: "plus" });
  expect(res.status).toBe(200);
  return ((await res.json()) as Preview).confirm.token;
}

const performPlus = (target: string, token: string, actor = "admin") =>
  post(`/admin/users/${target}/tier`, actor, { tier: "plus", confirm: token });

describe("an admin's note to a reader, and deleting one", () => {
  beforeEach(async () => {
    await wipe();
    await seedUser("admin");
    await seedUser("reader");
  });

  it("sends a single-user notification", async () => {
    const note = { title: "Heads up", body: "A note." };
    expect((await post("/admin/users/reader/notify", "admin", note)).status).toBe(200);
    const notes = await db().select().from(schema.notifications);
    expect(notes.map((n) => [n.userId, n.title])).toEqual([["reader", "Heads up"]]);
  });

  it("deletes a user, account and email with them, but not the acting admin", async () => {
    const remove = (id: string, confirm?: string) =>
      callApi(api, `/admin/users/${id}`, { method: "DELETE", user: "admin", body: { confirm } });
    expect((await remove("admin")).status).toBe(403);
    const { confirm } = (await (await remove("reader")).json()) as Preview;
    expect(await db().select().from(schema.profiles)).toHaveLength(2);
    expect((await remove("reader", confirm.token)).status).toBe(200);
    expect((await db().select().from(schema.user)).map((u) => u.id)).toEqual(["admin"]);
    expect((await db().select().from(schema.profiles)).map((p) => p.id)).toEqual(["admin"]);
  });

  it("refuses each to a reader", async () => {
    for (const [method, path, body] of [
      ["POST", "/admin/users/admin/notify", { title: "Hi", body: "There" }],
      ["POST", "/admin/users/admin/tier", { tier: "plus" }],
      ["DELETE", "/admin/users/admin", undefined],
    ] as const)
      expect((await callApi(api, path, { method, user: "reader", body })).status).toBe(403);
    expect(await profileOf("admin")).toMatchObject({ subscriptionTier: "free" });
  });
});

describe("admin 404 report and catalog health", () => {
  beforeEach(async () => {
    await wipe();
    await seedUser("admin");
    await seedUser("reader");
  });

  const get = (pathname: string, user = "admin") => callApi(api, pathname, { user });

  it("reports the counted 404s, most-hit first, with probes left out; admin only", async () => {
    const day = Math.floor(Date.now() / 86_400_000) * 86_400_000;
    const insert = env.DB.prepare(
      "INSERT INTO page_404_daily (id, day, path, referrer_host, kind, hit_count) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    );
    await env.DB.batch([
      insert.bind("a", day, "/old-page", "example.com", "page", 5),
      insert.bind("b", day, "/other", "", "page", 2),
      insert.bind("c", day, "/wp-login.php", "", "probe", 40),
    ]);
    const res = await get("/admin/not-found?days=7");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      days: number;
      items: Array<{ path: string; hits: number }>;
    };
    expect(body.items.map((i) => [i.path, i.hits])).toEqual([
      ["/old-page", 5],
      ["/other", 2],
    ]);
    expect((await get("/admin/not-found", "reader")).status).toBe(403);
    expect((await get("/admin/not-found?days=0")).status).toBe(422);
  });

  it("drops a book's date label when a year is set by hand", async () => {
    await seedBook("old", { publicationYear: -380, yearLabel: "c. 380 BC" });
    const patch = (body: unknown) =>
      callApi(api, "/admin/books/old", { method: "PATCH", user: "admin", body });
    const label = async () =>
      (await db().select().from(schema.books).where(eq(schema.books.id, "old")))[0].yearLabel;

    expect((await patch({ publisher: "Penguin" })).status).toBe(200);
    expect(await label()).toBe("c. 380 BC");
    // The edit form sends the year it was shown with every save: the same year is no new year.
    expect((await patch({ publisher: "Oxford", publicationYear: -380 })).status).toBe(200);
    expect(await label()).toBe("c. 380 BC");
    expect((await patch({ publicationYear: 1813 })).status).toBe(200);
    expect(await label()).toBeNull();
    // No year stored and none sent is the same year too.
    await db()
      .update(schema.books)
      .set({ publicationYear: null, yearLabel: "undated" })
      .where(eq(schema.books.id, "old"));
    expect((await patch({ publisher: "Penguin", publicationYear: null })).status).toBe(200);
    expect(await label()).toBe("undated");
  });

  it("finds the catalog's problems: counts for every check, findings for the one asked", async () => {
    const base = {
      author: "Jane Austen",
      source: "gutenberg",
      sourceType: "catalog",
      language: "en",
      description: "A novel.",
      epubUrl: "https://covers.foxing.app/x.epub",
      coverUrl: "https://covers.foxing.app/x.jpg",
      publicationYear: 1813,
      subjects: ["Fiction"],
    };
    await db()
      .insert(schema.books)
      .values([
        { ...base, id: "ok", title: "Emma", slug: "emma" },
        { ...base, id: "p1", title: "Pride and Prejudice", slug: "pride-1" },
        { ...base, id: "p2", title: "The Pride & Prejudice", slug: "pride-2", coverUrl: null },
        { ...base, id: "bad", title: "Persuasion", slug: "persuasion", isbn: "0306406153" },
      ]);
    const res = await get("/admin/catalog-health?check=duplicate_title_author");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      checkedBooks: number;
      checks: Array<{ check: string; count: number }>;
      items: Array<{ bookId: string; check: string }>;
    };
    expect(body.checkedBooks).toBe(4);
    const counts = Object.fromEntries(body.checks.map((c) => [c.check, c.count]));
    expect(counts).toMatchObject({
      duplicate_title_author: 2,
      missing_cover: 1,
      invalid_isbn: 1,
      missing_description: 0,
    });
    expect(body.items.map((i) => i.bookId).sort()).toEqual(["p1", "p2"]);
    expect((await get("/admin/catalog-health?check=nope")).status).toBe(422);
    expect((await get("/admin/catalog-health", "reader")).status).toBe(403);
  });
});

describe("admin role changes: preview then perform", () => {
  beforeEach(async () => {
    vi.useRealTimers();
    await wipe();
    await seedUser("admin");
    await seedUser("admin2");
    await seedUser("reader");
    await seedUser("other");
  });

  it("a single request only previews; the confirmation token performs it and records the actor", async () => {
    const res = await post("/admin/users/reader/tier", "admin", { tier: "plus" });
    expect(res.status).toBe(200);
    expect(await tierOf("reader")).toBe("free");
    expect(await auditRows("user.tier")).toHaveLength(0);

    const body = (await res.json()) as Preview;
    expect(body.preview).toMatchObject({ kind: "tier", from: "free", to: "plus" });
    expect(body.preview.target.username).toBe("reader");
    expect(body.confirm.token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);

    expect((await performPlus("reader", body.confirm.token)).status).toBe(200);
    expect(await tierOf("reader")).toBe("plus");
    const rows = await auditRows("user.tier");
    expect(rows).toHaveLength(1);
    expect(rows[0].actor).toBe("admin");
    expect(rows[0].params).toEqual({ id: "reader", from: "free", to: "plus" });
  });

  it("refuses a reused token", async () => {
    const token = await previewPlus("reader");
    expect((await performPlus("reader", token)).status).toBe(200);
    // With the target put back, only the spent token stands between a replay and a write.
    await db()
      .update(schema.profiles)
      .set({ subscriptionTier: "free" })
      .where(eq(schema.profiles.id, "reader"));

    expect((await performPlus("reader", token)).status).toBe(409);
    expect(await tierOf("reader")).toBe("free");
    expect(await auditRows("user.tier")).toHaveLength(1);
  });

  it("refuses an expired token", async () => {
    const token = await previewPlus("reader");
    vi.useFakeTimers({ now: Date.now() + 121_000, toFake: ["Date"] });
    const res = await performPlus("reader", token);
    vi.useRealTimers();
    expect(res.status).toBe(410);
    expect(await tierOf("reader")).toBe("free");
    expect(await auditRows("user.tier")).toHaveLength(0);
  });

  it("refuses a stale token when the target changed after the preview", async () => {
    const token = await previewPlus("reader");
    await db()
      .update(schema.profiles)
      .set({ subscriptionTier: "plus" })
      .where(eq(schema.profiles.id, "reader"));
    expect((await performPlus("reader", token)).status).toBe(409);
    expect(await auditRows("user.tier")).toHaveLength(0);
  });

  it("a token minted for one user cannot change another", async () => {
    const token = await previewPlus("reader");
    expect((await performPlus("other", token)).status).toBe(403);
    expect(await tierOf("other")).toBe("free");
    expect(await tierOf("reader")).toBe("free");
    expect(await auditRows("user.tier")).toHaveLength(0);
  });

  it("a token is bound to the admin who previewed it and to the change it previewed", async () => {
    const token = await previewPlus("reader");
    expect((await performPlus("reader", token, "admin2")).status).toBe(403);

    const suspendPreview = (await (
      await post("/admin/users/reader/suspend", "admin", { suspended: true })
    ).json()) as Preview;
    expect((await performPlus("reader", suspendPreview.confirm.token)).status).toBe(403);

    const reader = await profileOf("reader");
    expect(reader.subscriptionTier).toBe("free");
    expect(reader.isSuspended).toBe(false);
  });
});

// The operator bearer: the admin MCP Worker sends the token and names the acting admin. The token alone grants
// nothing; the actor must be a current, unsuspended admin, read from D1 on each request.
const OPERATOR_TOKEN = "test-operator-token-at-least-32-characters";
const operatorEnv = { ...env, ADMIN_OPERATOR_TOKEN: OPERATOR_TOKEN };

const operatorCall = (
  pathname: string,
  opts: { token?: string; actor?: string; method?: string; body?: unknown; envOverride?: object },
) =>
  api.fetch(
    new Request(`https://test.local${pathname}`, {
      method: opts.method ?? "GET",
      headers: {
        ...(opts.token !== undefined ? { Authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.actor ? { "X-Foxing-Admin-Id": opts.actor } : {}),
        ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
    (opts.envOverride ?? operatorEnv) as never,
  );

type Page<T> = { items: T[]; has_more: boolean; next_offset: number | null };

describe("admin operator bearer", () => {
  beforeEach(async () => {
    await wipe();
    await seedUser("admin");
    await seedUser("reader");
  });

  it("lets the operator read as a named admin", async () => {
    const res = await operatorCall("/admin/users", { token: OPERATOR_TOKEN, actor: "admin" });
    expect(res.status).toBe(200);
    const page = (await res.json()) as Page<{ id: string }>;
    expect(page.items.map((u) => u.id).sort()).toEqual(["admin", "reader"]);
    expect(page.has_more).toBe(false);
  });

  it("refuses a wrong token, no named admin, a non-admin or unknown actor, a suspended admin and routes outside /admin", async () => {
    await db()
      .update(schema.profiles)
      .set({ isSuspended: true })
      .where(eq(schema.profiles.id, "admin"));
    await seedUser("admin3");
    const read = async (path: string, opts: Parameters<typeof operatorCall>[1]) =>
      (await operatorCall(path, opts)).status;
    const t = OPERATOR_TOKEN;
    expect(await read("/admin/users", { token: "not-the-token", actor: "admin3" })).toBe(401);
    expect(await read("/admin/users", { token: t })).toBe(401);
    expect(await read("/admin/users", { token: t, actor: "reader" })).toBe(403);
    expect(await read("/admin/users", { token: t, actor: "ghost" })).toBe(403);
    expect(await read("/admin/stats", { token: t, actor: "admin" })).toBe(403);
    expect(await read("/account/export", { token: t, actor: "admin3" })).toBe(401);
    expect(await read("/admin/users", { token: t, actor: "admin3", envOverride: env })).toBe(503);
  });

  it("audits an operator write under the acting admin, marked via operator", async () => {
    const suspend = (body: object) =>
      operatorCall("/admin/users/reader/suspend", {
        token: OPERATOR_TOKEN,
        actor: "admin",
        method: "POST",
        body,
      });
    const preview = await suspend({ suspended: true });
    expect(preview.status).toBe(200);
    expect(
      (await db().select().from(schema.profiles).where(eq(schema.profiles.id, "reader")))[0]
        .isSuspended,
    ).toBe(false);
    const { token } = ((await preview.json()) as Preview).confirm;
    const res = await suspend({ suspended: true, confirm: token });
    expect(res.status).toBe(200);
    const [audit] = await db().select().from(schema.adminAuditLog);
    expect(audit.action).toBe("user.suspend");
    expect(audit.actor).toBe("admin");
    expect(audit.params).toEqual({ id: "reader", from: false, to: true, via: "operator" });
  });

  it("pages a list with has_more and next_offset", async () => {
    const first = await operatorCall("/admin/users?limit=1", {
      token: OPERATOR_TOKEN,
      actor: "admin",
    });
    const page1 = (await first.json()) as Page<{ id: string }>;
    expect(page1.items).toHaveLength(1);
    expect(page1.has_more).toBe(true);
    expect(page1.next_offset).toBe(1);

    const second = await operatorCall("/admin/users?limit=1&offset=1", {
      token: OPERATOR_TOKEN,
      actor: "admin",
    });
    const page2 = (await second.json()) as Page<{ id: string }>;
    expect(page2.items).toHaveLength(1);
    expect(page2.has_more).toBe(false);
    expect(page2.next_offset).toBeNull();
    expect(page2.items[0].id).not.toBe(page1.items[0].id);
    await db()
      .insert(schema.externalBookClubs)
      .values({ id: "ec", slug: "ec", name: "Club", shortName: "Club" });
    // The same year three times, with no month: the id breaks the tie, so no page repeats or drops a pick.
    await db()
      .insert(schema.externalBookClubPicks)
      .values(["a", "b", "c"].map((id) => ({ id, clubId: "ec", pickYear: 2026 })));
    await db()
      .insert(schema.bookOfTheMonth)
      .values([1, 2].map((month) => ({ id: `m${month}`, year: 2026, month })));
    const ids = async (path: string) => {
      const res = await operatorCall(path, { token: OPERATOR_TOKEN, actor: "admin" });
      const { items, next_offset } = (await res.json()) as Page<{ id: string }>;
      return [...items.map((i) => i.id), next_offset];
    };
    expect(await ids("/admin/picks?club_id=ec&limit=2")).toEqual(["a", "b", 2]);
    expect(await ids("/admin/picks?club_id=ec&limit=2&offset=2")).toEqual(["c", null]);
    expect(await ids("/admin/botm?limit=1")).toEqual(["m2", 1]);
    // A month has one pick.
    await seedBook("botm-book");
    const taken = await post("/admin/botm", "admin", {
      bookId: "botm-book",
      year: 2026,
      month: 2,
    });
    expect(taken.status).toBe(409);
    // A retailer link goes to that retailer.
    const linked = (amazonUrl: string) =>
      post("/admin/botm", "admin", { bookId: "botm-book", year: 2027, month: 3, amazonUrl });
    expect((await linked("https://amazon.com.evil.example/dp/1")).status).toBe(422);
    expect((await linked("https://amazon.online/dp/1")).status).toBe(422);
    expect((await linked("https://www.amazon.com/dp/1")).status).toBe(201);
  });

  it("lets only an admin delete a Book of the Month, and writes it to the audit log", async () => {
    await db().insert(schema.bookOfTheMonth).values({ id: "m1", year: 2026, month: 1 });
    const remove = (user?: string, through = api) =>
      callApi(through, "/admin/botm/m1", { method: "DELETE", user });
    const picks = () => db().select().from(schema.bookOfTheMonth);

    expect((await remove()).status).toBe(401);
    expect((await remove("reader")).status).toBe(403);
    const noAccess = testApi({ checkAdminAccess: async () => false });
    expect((await remove("admin", noAccess)).status).toBe(403);
    expect(await picks()).toHaveLength(1);
    expect(await db().select().from(schema.adminAuditLog)).toEqual([]);

    expect((await remove("admin")).status).toBe(200);
    expect(await picks()).toEqual([]);
    const [entry] = await db().select().from(schema.adminAuditLog);
    expect(entry).toMatchObject({ action: "botm.delete" });
    expect((await remove("admin")).status).toBe(404);
  });

  // Every request mcp/src sends (its tests answer them from a fake, so a route renamed here would pass there).
  it("has every route the admin MCP server calls, open to the operator", async () => {
    const sends = [
      "GET /admin/stats",
      "GET /admin/not-found",
      "GET /admin/users",
      "GET /admin/users/:id",
      "POST /admin/users/:id/suspend",
      "GET /admin/audit-log",
      "GET /admin/books",
      "PATCH /admin/books/:id",
      "POST /admin/books/:id/staff-pick",
      "GET /admin/catalog-health",
      "GET /admin/botm",
      "GET /admin/botm/:id",
      "POST /admin/botm",
      "PATCH /admin/botm/:id",
      "POST /admin/botm/:id/publish",
      "GET /admin/pick-clubs",
      "GET /admin/picks",
      "PATCH /admin/picks/:id",
      "POST /admin/picks/:id/publish",
    ];
    const routes = new Set(api.routes.map((r) => `${r.method} ${r.path}`));
    expect(sends.filter((route) => !routes.has(route))).toEqual([]);
    for (const route of sends) {
      const [method, path] = route.split(" ");
      const res = await operatorCall(path.replace(":id", "none"), {
        token: OPERATOR_TOKEN,
        actor: "admin",
        method,
        body: method === "GET" ? undefined : {},
      });
      // Answered by the route: 200, or its own refusal of an empty body or an id that names nothing.
      expect([200, 404, 422], `${route}: ${res.status}`).toContain(res.status);
      if (!path.includes(":id") && method === "GET") expect(res.status, route).toBe(200);
    }
  });

  it("answers 404 for an unknown user and 422 for a bad limit", async () => {
    const missing = await operatorCall("/admin/users/ghost", {
      token: OPERATOR_TOKEN,
      actor: "admin",
    });
    expect(missing.status).toBe(404);
    const bad = await operatorCall("/admin/users?limit=500", {
      token: OPERATOR_TOKEN,
      actor: "admin",
    });
    expect(bad.status).toBe(422);
  });
});

// An idle admin's fetch() gets a 401 it can show, not the redirect to Access's logout, which fetch would follow
// and read as a success.
const b64url = (value: object) =>
  btoa(JSON.stringify(value)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

describe("admin idle sign-out", () => {
  it("answers an idle admin's API call with a 401 the admin screens show", async () => {
    const iat = Math.floor(Date.now() / 1000) - 2 * 60 * 60;
    const token = `${b64url({ alg: "RS256" })}.${b64url({ sub: "admin", iat })}.sig`;
    const ctx = createExecutionContext();
    const res = await worker.fetch(
      new Request("https://foxing.test/api/v1/admin/announcements", {
        method: "POST",
        headers: { "cf-access-jwt-assertion": token, "content-type": "application/json" },
        body: "{}",
      }),
      env as unknown as Env,
      ctx,
    );
    await waitOnExecutionContext(ctx);
    expect(res.status).toBe(401);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("admin_idle");
  });
});

it("counts the shop buttons pressed over the last 30 days, and only for the two shops", async () => {
  await wipe();
  const press = async (shop: string) =>
    (await callApi(api, `/buy-clicks/${shop}`, { method: "POST" })).status;
  expect(await Promise.all(["bookshop", "amazon", "amazon", "library"].map(press))).toEqual([
    204, 204, 204, 404,
  ]);
  await db().insert(schema.buyClicks).values({ day: "2020-01-01", retailer: "amazon", clicks: 9 });
  expect((await adminRepo.getAdminStats(db())).shopClicks).toEqual({ bookshop: 1, amazon: 2 });
});
