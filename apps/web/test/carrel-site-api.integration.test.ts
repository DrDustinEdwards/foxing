import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import {
  createSiteApi,
  type ContentDoc,
  type Diff,
  type ErrorBody,
  type RevisionList,
  type WriteResult,
} from "@dustinedwards/site-api";
import { runConformance } from "@dustinedwards/site-api/conformance";
import { d1SiteApiStore } from "@dustinedwards/site-api/store";
import { memoryLimiter } from "@dustinedwards/site-api/testing";
import { adminRepo, catalogRepo, schema } from "@foxing/core";
import { Hono } from "hono";
import { createRequestHandler, RouterContextProvider, type ServerBuild } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sessionUserFromRequest } from "../app/lib/auth.server";
import { journalSiteAdapter } from "../app/lib/carrel/journal-adapter.server";
import { carrelKeyOffPrefix, carrelStep } from "../app/lib/carrel/site-api.server";
import { cloudflareContext, cspNonceContext } from "../app/context";
import { testApi, db, wipe } from "./test-api";

// Carrel's site API composed as workers/app.ts composes it: the off-prefix refusal and the site API's step with
// site-api's D1 store (so the conformance replay checks run), then /api/v1, then a stand-in catch-all. The "refused"
// tests send a request a guard must refuse and check that nothing in D1 changed.

// Fake test data only: not a real key.
const KEY = "test-carrel-key-0123456789abcdefghijklmnop";
const ORIGIN = "https://foxing.test";
const PREFIX = "/api/carrel/v1";

const allowAll = memoryLimiter();

function testEnv(overrides: Record<string, unknown> = {}): Env {
  return {
    ...env,
    CARREL_SITE_KEY: KEY,
    RATE_LIMITER: allowAll,
    ...overrides,
  } as unknown as Env;
}

// The real root and journal route (test/server-build.stub.ts), which a preview draws.
const renderDocument = createRequestHandler(
  () => import("virtual:react-router/server-build") as Promise<ServerBuild>,
  "test",
);

function worker() {
  const app = new Hono<{ Bindings: Env }>();
  app.route(
    "/api/v1",
    testApi({
      resolveSession: (req, e) => sessionUserFromRequest(req, e as unknown as Env),
    }),
  );
  app.all("*", (c) => c.text("page", 200));
  return {
    async fetch(request: Request, e: Env, ctx: ExecutionContext): Promise<Response> {
      const kit = {
        url: new URL(request.url),
        render: (r: Request, extra?: { set?: (context: RouterContextProvider) => void }) => {
          const context = new RouterContextProvider();
          context.set(cloudflareContext, { env: e, ctx });
          context.set(cspNonceContext, null);
          extra?.set?.(context);
          return renderDocument(r, context);
        },
        stylesheets: async () => [],
        purgeAfterWrite() {},
        secure: (response: Response) => response,
      };
      for (const step of [carrelKeyOffPrefix, carrelStep]) {
        const answer = await step(request, e, ctx, kit);
        if (answer) return answer;
      }
      return app.fetch(request, e, ctx);
    },
  };
}

const app = worker();

// Every write renders Markdown through Prelum (about 1.6 s, over vitest's 5 s default on a loaded runner).
vi.setConfig({ testTimeout: 30_000 });

async function call(path: string, init: RequestInit = {}, e: Env = testEnv()): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await app.fetch(new Request(`${ORIGIN}${path}`, init), e, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

/** A response body, read as the type the contract gives it. */
async function body<T = ErrorBody>(res: Response | Promise<Response>): Promise<T> {
  return (await (await res).json()) as T;
}

const withKey = (init: RequestInit = {}, key = KEY): RequestInit => ({
  ...init,
  headers: {
    authorization: `Bearer ${key}`,
    ...(init.body ? { "content-type": "application/json" } : {}),
    ...(init.headers as Record<string, string> | undefined),
  },
});

const json = (method: string, body: unknown) => withKey({ method, body: JSON.stringify(body) });

async function seedPost(slug: string, opts: { isPublished?: boolean } = {}) {
  const id = await adminRepo.createJournalPost(
    db(),
    {
      title: `Title ${slug}`,
      slug,
      content: "Original body.",
      isPublished: opts.isPublished ?? false,
    },
    null,
  );
  const row = await adminRepo.getJournalById(db(), id);
  if (!row) throw new Error("seed failed");
  return row;
}

const source = (
  title: string,
  body = "New body.",
  extra = 'authors: ["Foxing"]\nseries: null\nseriesPart: null',
) =>
  `---\ntitle: ${JSON.stringify(title)}\nexcerpt: null\ncover_image_url: null\ncover_image_alt: null\ntags: ["essays"]\nfeatured: false\n${extra}\n---\n\n${body}`;

/** A staff member a post can credit (fake data): an account on the test admin list (vitest.config.ts), with a display name. */
async function seedStaff(id: string, displayName: string) {
  const at = new Date();
  await db().insert(schema.user).values({
    id,
    name: displayName,
    email: "admin@example.com",
    emailVerified: true,
    createdAt: at,
    updatedAt: at,
  });
  await db()
    .insert(schema.profiles)
    .values({ id, username: id, displayName, createdAt: at, updatedAt: at });
}

async function auditRows() {
  return db().select().from(schema.adminAuditLog);
}

beforeEach(wipe);

describe("Carrel site API: conformance", () => {
  it("passes site-api's own conformance suite", async () => {
    await seedPost("conformance-seed");
    const report = await runConformance({
      baseUrl: ORIGIN,
      key: KEY,
      fetch: ((input: RequestInfo | URL, init?: RequestInit) =>
        call(String(input).slice(ORIGIN.length), init)) as typeof fetch,
    });
    const failed = report.checks.filter((c) => !c.ok);
    expect(failed).toEqual([]);
    expect(report.checks.some((c) => c.name.startsWith("media"))).toBe(true);
    expect(report.ok).toBe(true);
    expect(await auditRows()).toEqual([]);
  });
});

describe("refused: the key off its prefix", () => {
  const paths = [
    "/api/carrel/v2/meta",
    "/api/carrel/v1x/meta",
    "/api/carrel/meta",
    "/journal",
    "/admin/journal",
    "/api/v1/reads",
    "/api/v1/me",
    "/api/auth/get-session",
  ];

  it("is refused at every path outside the prefix", async () => {
    for (const path of paths) {
      const res = await call(path, withKey());
      expect(res.status, path).toBe(401);
      expect(await res.json()).toEqual({
        error: "unauthorized",
        message: "The Carrel key is accepted only under /api/carrel/v1.",
      });
    }
  });

  it("leaves a request without the key alone", async () => {
    const res = await call("/journal");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("page");
  });
});

describe("refused: the wrong key", () => {
  const cases: Array<[string, RequestInit]> = [
    ["no header", {}],
    ["a different key", withKey({}, "z".repeat(KEY.length))],
    ["the key with one character more", withKey({}, `${KEY}x`)],
    ["the key under another scheme", { headers: { authorization: `Basic ${KEY}` } }],
  ];

  it("refuses each, and leaves the post alone", async () => {
    const post = await seedPost("wrong-key-target");
    const at = `${PREFIX}/content/wrong-key-target`;
    const expectedVersion = String(post.updatedAt.getTime());
    const draft = JSON.stringify({ source: source("Taken"), expectedVersion, changeId: "w1" });
    const live = JSON.stringify({ expectedVersion, changeId: "w2" });
    for (const [name, { headers }] of cases)
      for (const [path, init] of [
        [`${PREFIX}/content`, {}],
        [`${at}/draft`, { method: "PUT", body: draft }],
        [`${at}/publish`, { method: "POST", body: live }],
      ] as const) {
        const res = await call(path, {
          ...init,
          headers: { "content-type": "application/json", ...(headers as Record<string, string>) },
        });
        expect(res.status, `${name}: ${path}`).toBe(401);
        expect(await res.json(), name).toMatchObject({
          error: "unauthorized",
          message: "Unauthorized.",
        });
      }
    expect(await adminRepo.getJournalById(db(), post.id)).toEqual(post);
    expect(await db().select().from(schema.journalPostVersions)).toEqual([]);
    expect(await auditRows()).toEqual([]);
  });

  it("refuses everything while the site key is unset", async () => {
    const res = await call(`${PREFIX}/meta`, withKey(), testEnv({ CARREL_SITE_KEY: undefined }));
    expect(res.status).toBe(503);
    expect((await body(res)).error).toBe("not-configured");
  });
});

describe("refused: a stale expectedVersion", () => {
  it("refuses a save, a publish and a create over an existing id, and writes nothing", async () => {
    const post = await seedPost("stale-target");
    const current = String(post.updatedAt.getTime());
    const stale = String(post.updatedAt.getTime() - 1);

    const save = await call(
      `${PREFIX}/content/stale-target/draft`,
      json("PUT", { source: source("Overwritten"), expectedVersion: stale, changeId: "c1" }),
    );
    expect(save.status).toBe(409);
    expect(await save.json()).toMatchObject({ error: "version-conflict", currentVersion: current });

    const publish = await call(
      `${PREFIX}/content/stale-target/publish`,
      json("POST", { expectedVersion: stale, changeId: "c2" }),
    );
    expect(publish.status).toBe(409);

    const create = await call(
      `${PREFIX}/content/stale-target/draft`,
      json("PUT", { source: source("Second"), expectedVersion: null, changeId: "c3" }),
    );
    expect(create.status).toBe(409);

    const after = await adminRepo.getJournalById(db(), post.id);
    expect(after).toEqual(post);
    expect(await db().select().from(schema.journalPostVersions)).toEqual([]);
    expect(await auditRows()).toEqual([]);
  });

  it("lands one of two saves made in the same millisecond, and keeps one earlier version", async () => {
    const id = await adminRepo.createJournalPost(
      db(),
      { title: "T", slug: "same-ms", content: "c" },
      null,
    );
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
    const saves = await Promise.all(
      ["one", "two"].map((content) => adminRepo.updateJournalPost(db(), id, { content }, null)),
    );
    vi.restoreAllMocks();
    expect(saves.filter(Boolean)).toHaveLength(1);
    expect(await adminRepo.listJournalVersions(db(), id)).toHaveLength(1);
  });

  it("refuses a version for an id that does not exist, with a null currentVersion", async () => {
    const res = await call(
      `${PREFIX}/content/no-such-post/publish`,
      json("POST", { expectedVersion: "123", changeId: "c4" }),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "version-conflict", currentVersion: null });
  });
});

describe("refused: an unknown route", () => {
  const cases: Array<[string, string]> = [
    ["GET", `${PREFIX}/no-such-route`],
    ["GET", `${PREFIX}/admin/journal`],
    ["POST", `${PREFIX}/content/a-post/delete`],
    ["GET", `${PREFIX}/content/a-post/source`],
  ];

  it("answers each with 404 and writes nothing", async () => {
    await seedPost("a-post");
    for (const [method, path] of cases) {
      const res = await call(path, withKey({ method }));
      expect(res.status, `${method} ${path}`).toBe(404);
      expect((await body(res)).error).toBe("not-found");
    }
    expect(await auditRows()).toEqual([]);
  });
});

describe("Carrel site API: the rate limit", () => {
  it("answers 429 when the limiter refuses and 503 when it is missing", async () => {
    const limited = await call(
      `${PREFIX}/meta`,
      withKey(),
      testEnv({ RATE_LIMITER: memoryLimiter(() => false) }),
    );
    expect(limited.status).toBe(429);
    const unbound = await call(`${PREFIX}/meta`, withKey(), testEnv({ RATE_LIMITER: undefined }));
    expect(unbound.status).toBe(503);
  });
});

describe("Carrel site API: the Journal adapter", () => {
  it("draws a chart on the post page and refuses one it cannot draw", async () => {
    const chart = (label: string) =>
      `:::chart{type="bar" x="book" y="n" alt="Counts" title="Counts"}\n\`\`\`csv\nbook,n\n${label},2\nDemons,1\n\`\`\`\n:::`;
    const save = (label: string) =>
      call(
        `${PREFIX}/content/charted/draft`,
        json("PUT", {
          source: source("Charted", chart(label)),
          expectedVersion: null,
          changeId: `ch-${label.length}`,
        }),
      );
    const refused = await save("The Brothers Karamazov, the whole long title of it");
    expect(refused.status).toBe(422);
    expect((await body(refused)).message).toContain("cannot be drawn");
    expect((await save("Crime")).status).toBe(200);

    const page = await call(
      `${PREFIX}/preview`,
      json("POST", { source: source("Charted", chart("Crime")) }),
    );
    const html = await page.text();
    expect(html).toContain('class="cap-chart"');
    expect(html).toContain('data-island="charts"');
  });

  it("creates a draft, first-publishes it, and records Carrel's changeId", async () => {
    const bad = await call(
      `${PREFIX}/content/Bad_Slug/draft`,
      json("PUT", { source: source("T"), expectedVersion: null, changeId: "ch-bad" }),
    );
    expect(bad.status).toBe(422);
    expect((await body(bad)).message).toContain("the id (slug)");

    const created = await call(
      `${PREFIX}/content/new-essay/draft`,
      json("PUT", {
        source: source("A new essay", "Body *one*."),
        expectedVersion: null,
        changeId: "ch-create",
      }),
    );
    expect(created.status).toBe(200);
    const draft = await body<WriteResult>(created);
    expect(draft).toMatchObject({ id: "new-essay", status: "draft", changeId: "ch-create" });

    const row = await adminRepo.getJournalBySlug(db(), "new-essay");
    expect(row).toMatchObject({
      title: "A new essay",
      content: "Body *one*.",
      tags: ["essays"],
      authorId: null,
    });
    expect(row?.isPublished).toBe(false);

    const published = await call(
      `${PREFIX}/content/new-essay/publish`,
      json("POST", { expectedVersion: draft.version, changeId: "ch-publish" }),
    );
    expect(published.status).toBe(200);
    expect(await published.json()).toMatchObject({ status: "published", changeId: "ch-publish" });

    const doc = await body<ContentDoc>(call(`${PREFIX}/content/new-essay`, withKey()));
    expect(doc).toMatchObject({ status: "published", path: "/journal/new-essay", kind: "journal" });
    expect(doc.publishedAt).not.toBeNull();
    expect(doc.source).toBe(source("A new essay", "Body *one*."));

    const audit = await auditRows();
    expect(audit.map((a) => [a.action, a.actor, a.params?.changeId])).toEqual(
      expect.arrayContaining([
        ["journal.create", "carrel", "ch-create"],
        ["journal.publish", "carrel", "ch-publish"],
      ]),
    );
    expect(audit.find((a) => a.action === "journal.publish")?.params?.firstPublish).toBe(true);
  });

  it("credits a staff author and a series, filters by author, and keeps every field of every write in history", async () => {
    await seedStaff("staff-1", "Ada Reader");
    const post = await seedPost("edited", { isPublished: true });
    const credited = 'authors: ["Ada Reader"]\nseries: "Rereading Eliot"\nseriesPart: "2"';
    const save = (src: string, expectedVersion: string, changeId: string) =>
      call(
        `${PREFIX}/content/edited/draft`,
        json("PUT", { source: src, expectedVersion, changeId }),
      );

    const unknown = await save(
      source("T", "B", 'authors: ["Someone Else"]\nseries: null\nseriesPart: null'),
      String(post.updatedAt.getTime()),
      "ch-unknown",
    );
    expect(unknown.status).toBe(422);
    expect((await body(unknown)).message).toContain("Foxing, Ada Reader");

    const saved = await save(
      source("Edited title", "Edited body.", credited),
      String(post.updatedAt.getTime()),
      "ch-edit",
    );
    expect(saved.status).toBe(200);
    const after = await body<WriteResult>(saved);
    expect(after.status).toBe("published");
    expect(await adminRepo.getJournalBySlug(db(), "edited")).toMatchObject({
      authorId: "staff-1",
      series: "Rereading Eliot",
      seriesPart: 2,
    });
    const doc = await body<ContentDoc>(call(`${PREFIX}/content/edited`, withKey()));
    expect(doc.authors).toEqual(["Ada Reader"]);
    expect(doc.source).toBe(source("Edited title", "Edited body.", credited));

    await seedPost("uncredited");
    const ids = async (author: string) =>
      (
        await body<{ items: Array<{ id: string }> }>(
          call(`${PREFIX}/content?author=${encodeURIComponent(author)}`, withKey()),
        )
      ).items.map((i) => i.id);
    expect(await ids("Ada Reader")).toEqual(["edited"]);
    expect(await ids("Foxing")).toEqual(["uncredited"]);
    expect(await ids("Nobody")).toEqual([]);

    const down = await body<WriteResult>(
      call(
        `${PREFIX}/content/edited/unpublish`,
        json("POST", { expectedVersion: after.version, changeId: "ch-down" }),
      ),
    );
    await call(
      `${PREFIX}/content/edited/publish`,
      json("POST", { expectedVersion: down.version, changeId: "ch-up" }),
    );
    const revisions = (
      await body<RevisionList>(call(`${PREFIX}/content/edited/revisions`, withKey()))
    ).items;
    expect(revisions.map((r) => [r.author, r.message.split(".")[0]])).toEqual([
      ["Ada Reader", "The post as it stands now"],
      ["Ada Reader", "The post before it was published"],
      ["Ada Reader", "The post before it was taken off the Journal"],
      ["Foxing", "The post before a save"],
    ]);
    const first = revisions[3].version;
    const original = await call(`${PREFIX}/content/edited/revisions/${first}`, withKey());
    expect(await original.text()).toContain("tags: []");
    const diff = await body<Diff>(call(`${PREFIX}/content/edited/diff?from=${first}`, withKey()));
    expect(diff.patch).toContain("-Original body.");
    expect(diff.patch).toContain("+Edited body.");
    expect(diff.patch).toContain('+tags: ["essays"]');
  });

  it("keeps each post's newest fifty earlier versions", async () => {
    const [long, short] = [await seedPost("long"), await seedPost("short")];
    const version = (postId: string, n: number) => ({
      id: `${postId}-${n}`,
      postId,
      title: "T",
      content: "C",
      savedAt: new Date(n),
    });
    const rows = [
      ...Array.from({ length: 53 }, (_, n) => version(long.id, n)),
      version(short.id, 1),
    ];
    for (const row of rows) await db().insert(schema.journalPostVersions).values(row);
    await adminRepo.pruneJournalVersions(db());
    const left = await db().select().from(schema.journalPostVersions);
    const of = (id: string) => left.filter((v) => v.postId === id).map((v) => +v.savedAt);
    expect(of(short.id)).toEqual([1]);
    expect(of(long.id)).toHaveLength(50);
    expect(Math.min(...of(long.id))).toBe(3);
  });

  it("refuses a schedule, since Carrel holds it, and the draft stays off the Journal", async () => {
    const draft = await seedPost("dated");
    const refused = await call(
      `${PREFIX}/content/dated/schedule`,
      json("POST", {
        expectedVersion: String(draft.updatedAt.getTime()),
        changeId: "ch-schedule",
        publishAt: "2030-01-01T15:00:00.000Z",
      }),
    );
    expect(refused.status).toBe(404);
    expect(await catalogRepo.getPostBySlug(db(), "dated")).toBeNull();
    const doc = await body<ContentDoc>(call(`${PREFIX}/content/dated`, withKey()));
    expect([doc.status, doc.version]).toEqual(["draft", String(draft.updatedAt.getTime())]);
    const cron = createSiteApi({
      adapter: journalSiteAdapter({ env: testEnv(), sourceIp: null }),
      key: KEY,
      limiter: allowAll,
      store: d1SiteApiStore(env.DB),
      log: () => {},
    });
    expect(await cron.runMaintenance()).toEqual({ emptied: 0, retried: 0 });
  });

  it("previews an unsaved draft as the journal route draws it, never indexed, without writing", async () => {
    await seedStaff("staff-2", "Ada Reader");
    const res = await call(
      `${PREFIX}/preview`,
      json("POST", {
        source: source(
          "Preview me",
          "New body.",
          'authors: ["Ada Reader"]\nseries: "Rereading Eliot"\nseriesPart: 3',
        ),
      }),
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Preview me");
    expect(html).toContain("Ada Reader");
    expect(html).toContain("<p>New body.</p>");
    expect(html.match(/<meta name="robots"[^>]*>/g)).toEqual([
      '<meta name="robots" content="noindex"/>',
    ]);
    expect(await db().select().from(schema.journalPosts)).toEqual([]);
  });
});

describe("Carrel site API: rename, trash and preview links", () => {
  const post = (id: string, op: string, b: unknown) =>
    call(`${PREFIX}/content/${id}/${op}`, json("POST", b));

  it("renames a live post with a 301 at its old address; a trashed one leaves the Journal and is deleted only from the trash", async () => {
    const live = await seedPost("old-name", { isPublished: true });
    const renamed = await post("old-name", "rename", {
      newId: "new-name",
      expectedVersion: String(live.updatedAt.getTime()),
      changeId: "ch-rename",
    });
    expect(renamed.status, await renamed.clone().text()).toBe(200);
    const moved = await body<WriteResult & { previousPath: string | null }>(renamed);
    expect(moved).toMatchObject({
      id: "new-name",
      status: "published",
      previousPath: "/journal/old-name",
    });
    expect(await catalogRepo.getJournalSlugRedirect(db(), "old-name")).toBe("new-name");
    expect((await call(`${PREFIX}/content/old-name`, withKey())).status).toBe(404);

    const del = (version: string, changeId: string) =>
      call(`${PREFIX}/content/new-name?expectedVersion=${version}&changeId=${changeId}`, {
        ...withKey(),
        method: "DELETE",
      });
    expect((await del(moved.version, "ch-del-1")).status).toBe(422);
    const trashed = await body<WriteResult>(
      post("new-name", "trash", { expectedVersion: moved.version, changeId: "ch-trash" }),
    );
    expect(trashed.status).toBe("draft");
    expect(await catalogRepo.getPostBySlug(db(), "new-name")).toBeNull();
    expect(await d1SiteApiStore(env.DB).isGone("/journal/new-name")).toBe(true);
    expect(await catalogRepo.getJournalSlugRedirect(db(), "old-name")).toBeNull();
    const listed = await body<{ items: Array<{ id: string }>; filtered: string[] }>(
      call(`${PREFIX}/content?trashed=true`, withKey()),
    );
    expect([listed.items.map((i) => i.id), listed.filtered]).toEqual([["new-name"], ["trashed"]]);
    expect((await del(trashed.version, "ch-del-2")).status).toBe(200);
    expect(await adminRepo.getJournalById(db(), live.id)).toBeNull();
    expect(await db().select().from(schema.journalSlugRedirects)).toEqual([]);
  });

  it("opens a preview link without the key, never indexed, until its post goes to the trash", async () => {
    const draft = await seedPost("shared-draft");
    const made = await call(
      `${PREFIX}/preview-links`,
      json("POST", { id: "shared-draft", changeId: "ch-link" }),
    );
    expect(made.status, await made.clone().text()).toBe(201);
    const { url } = await body<{ url: string }>(made);
    const path = new URL(url).pathname;
    const open = await call(path);
    expect(open.status).toBe(200);
    expect(open.headers.get("x-robots-tag")).toContain("noindex");
    expect(await open.text()).toContain("Original body.");

    await post("shared-draft", "trash", {
      expectedVersion: String(draft.updatedAt.getTime()),
      changeId: "ch-trash-link",
    });
    expect((await call(path)).status).toBe(410);
  });
});
