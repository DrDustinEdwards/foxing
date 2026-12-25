import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { OUTSIDE_DATA_NOTICE } from "@dustinedwards/site-runtime/mcp-server";

import { encodeOffsetCursor } from "@dustinedwards/site-runtime/admin-mcp-kit";

import type { ToolEnv } from "../src/tool-kit.ts";
import { TOOLS } from "../src/tools.ts";
import { FOXING_ADMIN_ID, TOKEN, fakeFoxing, fakeLog, freshEnv, type FakeFoxing } from "./fakes.ts";

let foxing: FakeFoxing;
let env: ToolEnv;

beforeEach(() => {
  foxing = fakeFoxing();
  env = freshEnv(foxing, fakeLog());
});

const tool = (name: string) => {
  const found = TOOLS.find((t) => t.name === name);
  assert.ok(found, `no tool ${name}`);
  return found;
};
/** Parsed by the tool's input schema first, as the MCP server does, so a real confirm token must fit it. */
const call = (name: string, args: Record<string, unknown> = {}) =>
  tool(name).handler(env, tool(name).config.inputSchema.parse(args));
/** A write tool's two calls: the preview, then the same arguments with its confirm token. */
const confirmCall = async (name: string, args: Record<string, unknown>) => {
  const preview = await call(name, args);
  assert.equal(preview.structuredContent?.confirmation_required, true, preview.content[0].text);
  return call(name, { ...args, confirm: preview.structuredContent?.confirm });
};
const path = (i = 0) =>
  `${foxing.calls[i].method} ${foxing.calls[i].url.pathname}${foxing.calls[i].url.search}`;

describe("every request", () => {
  test("carries the operator bearer and the acting admin, over the binding to /api/v1/admin", async () => {
    await call("foxing_get_health");
    assert.equal(foxing.calls.length, 2);
    const sent = foxing.calls[0];
    assert.equal(sent.url.origin, "https://foxing.app");
    assert.equal(sent.url.pathname, "/api/v1/admin/stats");
    assert.equal(sent.headers.get("authorization"), `Bearer ${TOKEN}`);
    assert.equal(sent.headers.get("x-foxing-admin-id"), FOXING_ADMIN_ID);
  });

  test("the token appears in no tool output", async () => {
    foxing.reply({ throws: new Error(`refused Bearer ${TOKEN}`) });
    const out = await call("foxing_find_user", { query: "a" });
    assert.equal(out.isError, true);
    assert.ok(!JSON.stringify(out).includes(TOKEN));
  });
});

describe("reader data (rule 12.5)", () => {
  test("12.5: reader-written text is marked as data", async () => {
    // A Book of the Month can name a community book, whose title its reader wrote.
    for (const [name, args] of [
      ["foxing_find_user", { query: "x" }],
      ["foxing_inspect_book", { query: "x" }],
      ["foxing_read_book_of_month", { action: "list" }],
      ["foxing_read_book_of_month", { action: "get", botm_id: "b1" }],
    ] as const) {
      foxing.reply({ body: { items: [], has_more: false, next_offset: null } });
      const out = await call(name, args);
      assert.ok(out.content[0].text.startsWith(OUTSIDE_DATA_NOTICE));
      assert.match(out.content[0].text, /<data label="foxing-reader-data">/);
    }
  });
});

describe("refusals", () => {
  test("the API's message, code and details come back verbatim as a tool error", async () => {
    foxing.reply({
      status: 422,
      body: {
        type: "about:blank",
        title: "Unprocessable Content",
        status: 422,
        code: "validation",
        detail: "Invalid request.",
        errors: [{ path: "limit", message: "bad" }],
      },
    });
    const out = await call("foxing_find_user", { limit: 50 });
    assert.equal(out.isError, true);
    assert.equal(
      out.content[0].text,
      'Invalid request.\ncode: validation\ndetails: {"errors":[{"path":"limit","message":"bad"}]}',
    );
    assert.equal(out.structuredContent?.status, 422);
  });

  test("an unreachable API reads as this server's failure, not an API refusal", async () => {
    foxing.reply({ throws: new Error("connection reset") });
    const out = await call("foxing_get_health");
    assert.match(out.content[0].text, /could not complete its request .*unreachable/);
    assert.ok(!out.content[0].text.includes("connection reset"));
  });

  test("a missing or short operator token refuses before any request", async () => {
    for (const token of [undefined, "short"]) {
      env.ADMIN_OPERATOR_TOKEN = token;
      const read = await call("foxing_get_health");
      const write = await call("foxing_edit_book", { book_id: "b1", title: "X" });
      for (const out of [read, write]) assert.match(out.content[0].text, /\(unconfigured\)/);
    }
    assert.equal(foxing.calls.length, 0);
  });
});

describe("what each tool sends", () => {
  test("read tools pass the search, the page and an encoded id", async () => {
    foxing.reply({ body: { items: [], has_more: true, next_offset: 15 } });
    const page = await call("foxing_find_user", {
      query: "ada",
      limit: 5,
      cursor: encodeOffsetCursor(10),
    });
    assert.equal(page.structuredContent?.next_cursor, encodeOffsetCursor(15));
    assert.equal(page.structuredContent?.next_offset, undefined);
    await call("foxing_inspect_book", { query: "Persuasion" });
    await call("foxing_get_user_state", { user_id: "a/b" });
    await call("foxing_read_audit_log", { limit: 10, cursor: encodeOffsetCursor(20) });
    assert.equal(path(0), "GET /api/v1/admin/users?q=ada&limit=5&offset=10");
    assert.equal(path(1), "GET /api/v1/admin/books?q=Persuasion");
    assert.equal(path(2), "GET /api/v1/admin/users/a%2Fb");
    assert.equal(path(3), "GET /api/v1/admin/audit-log?limit=10&offset=20");
  });

  test("foxing_edit_book maps fields to the API's names and sets the staff pick", async () => {
    const out = await confirmCall("foxing_edit_book", {
      book_id: "b1",
      title: "Persuasion",
      publication_year: 1817,
      staff_pick: { on: true, note: "A favorite" },
    });
    assert.equal(path(0), "PATCH /api/v1/admin/books/b1");
    assert.deepEqual(foxing.calls[0].body, { title: "Persuasion", publicationYear: 1817 });
    assert.equal(path(1), "POST /api/v1/admin/books/b1/staff-pick");
    assert.deepEqual(foxing.calls[1].body, { on: true, note: "A favorite" });
    assert.deepEqual(out.structuredContent, {
      book_id: "b1",
      applied: { fields: ["title", "publicationYear"], staff_pick: true },
    });
  });

  test("foxing_edit_book says which half landed when the staff pick is refused", async () => {
    foxing.reply(
      { body: { ok: true } },
      { status: 404, body: { code: "not_found", detail: "Not found." } },
    );
    const out = await confirmCall("foxing_edit_book", {
      book_id: "b1",
      title: "X",
      staff_pick: { on: false },
    });
    assert.equal(out.isError, true);
    assert.match(
      out.content[0].text,
      /^The field changes were applied; the staff pick was refused\.\nNot found\./,
    );
  });

  test("foxing_set_book_of_month creates, updates and publishes; foxing_read_book_of_month pages the list", async () => {
    foxing.reply({ status: 201, body: { id: "m1" } });
    await confirmCall("foxing_set_book_of_month", {
      action: "create",
      year: 2026,
      month: 11,
      book_id: "b1",
      curator_note: "Read it slowly.",
      bookshop_url: "https://bookshop.org/x",
    });
    assert.equal(path(0), "POST /api/v1/admin/botm");
    assert.deepEqual(foxing.calls[0].body, {
      bookId: "b1",
      year: 2026,
      month: 11,
      curatorNote: "Read it slowly.",
      bookshopUrl: "https://bookshop.org/x",
    });

    await confirmCall("foxing_set_book_of_month", {
      action: "update",
      botm_id: "m1",
      category: "Classics",
    });
    assert.equal(path(1), "PATCH /api/v1/admin/botm/m1");
    assert.deepEqual(foxing.calls[1].body, { category: "Classics" });

    await confirmCall("foxing_set_book_of_month", { action: "unpublish", botm_id: "m1" });
    assert.equal(path(2), "POST /api/v1/admin/botm/m1/publish");
    assert.deepEqual(foxing.calls[2].body, { on: false });

    foxing.reply({ body: { items: [1, 2], has_more: true, next_offset: 2 } });
    const page = await call("foxing_read_book_of_month", { action: "list", limit: 2 });
    assert.equal(path(3), "GET /api/v1/admin/botm?limit=2");
    assert.deepEqual(page.structuredContent, {
      notice: OUTSIDE_DATA_NOTICE,
      items: [1, 2],
      has_more: true,
      next_cursor: encodeOffsetCursor(2),
    });
  });

  test("an edit with nothing to change, a create with no month, and a field the action ignores send nothing", async () => {
    const publish = await call("foxing_set_book_of_month", {
      action: "publish",
      botm_id: "m1",
      category: "Classics",
    });
    assert.match(publish.content[0].text, /does not use category/);
    const edit = await call("foxing_edit_book", { book_id: "b1" });
    const create = await call("foxing_set_book_of_month", { action: "create", year: 2026 });
    assert.equal(edit.isError, true);
    assert.equal(create.isError, true);
    assert.equal(foxing.calls.length, 0);
  });

  test("foxing_review_club_picks reads the clubs and one club's picks, paged", async () => {
    foxing.reply(
      { body: { items: [{ id: "c1" }] } },
      { body: { items: [{ id: "p1" }], has_more: true, next_offset: 1 } },
    );
    const out = await call("foxing_review_club_picks", { club_id: "c1", limit: 1 });
    assert.equal(path(0), "GET /api/v1/admin/pick-clubs");
    assert.equal(path(1), "GET /api/v1/admin/picks?club_id=c1&limit=1");
    assert.deepEqual(out.structuredContent, {
      notice: OUTSIDE_DATA_NOTICE,
      clubs: [{ id: "c1" }],
      picks: {
        items: [{ id: "p1" }],
        has_more: true,
        next_cursor: encodeOffsetCursor(1),
      },
    });
  });

  test("foxing_publish_club_pick edits, then publishes", async () => {
    await confirmCall("foxing_publish_club_pick", {
      pick_id: "p1",
      curator_quote: "Yes.",
      publish: true,
    });
    assert.equal(path(0), "PATCH /api/v1/admin/picks/p1");
    assert.deepEqual(foxing.calls[0].body, { curatorQuote: "Yes." });
    assert.equal(path(1), "POST /api/v1/admin/picks/p1/publish");
    assert.deepEqual(foxing.calls[1].body, { on: true });
  });
});

describe("health, moderation and catalog health", () => {
  test("foxing_get_health folds in the 404 report, and survives the report being refused", async () => {
    const stats = { totalUsers: 1, recentSignups: [] };
    foxing.reply(
      { body: stats },
      {
        body: {
          days: 7,
          items: [
            { path: "/old", hits: 5 },
            { path: "/x", hits: 2 },
          ],
        },
      },
    );
    const out = await call("foxing_get_health");
    assert.equal(path(0), "GET /api/v1/admin/stats");
    assert.equal(path(1), "GET /api/v1/admin/not-found?days=7&limit=10");
    assert.deepEqual(out.structuredContent?.notFound, {
      days: 7,
      listedHits: 7,
      top: [
        { path: "/old", hits: 5 },
        { path: "/x", hits: 2 },
      ],
    });

    foxing.reply({ body: stats }, { status: 500, body: { code: "internal", detail: "boom" } });
    const degraded = await call("foxing_get_health");
    assert.notEqual(degraded.isError, true);
    assert.match(
      String(
        (degraded.structuredContent?.notFound as { unavailable: string } | undefined)?.unavailable,
      ),
      /boom/,
    );
    assert.equal(degraded.structuredContent?.totalUsers, 1);
  });

  test("foxing_moderate_user passes the API's two steps through: preview, then perform with its token", async () => {
    const token = `${"a".repeat(40)}.${"a".repeat(43)}`;
    foxing.reply(
      {
        body: {
          preview: { kind: "suspend", from: false, to: true, summary: "@ada is suspended" },
          confirm: { token, expiresAt: "2026-11-07T16:00:00.000Z" },
        },
      },
      { body: { ok: true } },
    );
    const preview = await call("foxing_moderate_user", { user_id: "u/1", suspended: true });
    assert.equal(path(0), "POST /api/v1/admin/users/u%2F1/suspend");
    assert.deepEqual(foxing.calls[0].body, { suspended: true });
    assert.equal(preview.structuredContent?.confirmation_required, true);
    assert.equal(preview.structuredContent?.confirm, token);
    assert.match(preview.content[0].text, /<data label="foxing-reader-data">/);

    const done = await call("foxing_moderate_user", {
      user_id: "u/1",
      suspended: true,
      confirm: token,
    });
    assert.deepEqual(foxing.calls[1].body, { suspended: true, confirm: token });
    assert.deepEqual(done.structuredContent, { ok: true, user_id: "u/1", suspended: true });
  });

  test("foxing_moderate_user relays the API's refusal of a stale token", async () => {
    foxing.reply({
      status: 409,
      body: {
        code: "conflict",
        detail: "This confirmation has expired or was already used.",
      },
    });
    const out = await call("foxing_moderate_user", {
      user_id: "u1",
      suspended: false,
      confirm: `${"b".repeat(40)}.${"b".repeat(43)}`,
    });
    assert.equal(out.isError, true);
    assert.match(out.content[0].text, /^This confirmation has expired/);
    const schema = tool("foxing_moderate_user").config.inputSchema;
    assert.equal(
      schema.safeParse({ user_id: "u", suspended: true, confirm: "short" }).success,
      false,
    );
  });

  test("foxing_check_catalog sends the check and the page, and turns the offset into a cursor", async () => {
    foxing.reply({
      body: {
        checkedBooks: 2,
        checks: [],
        publishedWithoutBook: { botm: 0, picks: 0 },
        items: [],
        has_more: true,
        next_offset: 30,
      },
    });
    const out = await call("foxing_check_catalog", {
      check: "duplicate_isbn",
      limit: 10,
      cursor: encodeOffsetCursor(20),
    });
    assert.equal(
      path(),
      "GET /api/v1/admin/catalog-health?check=duplicate_isbn&limit=10&offset=20",
    );
    assert.equal(out.structuredContent?.next_cursor, encodeOffsetCursor(30));
    assert.equal(
      tool("foxing_check_catalog").config.inputSchema.safeParse({ check: "nope" }).success,
      false,
    );
  });
});

describe("confirmation (T11)", () => {
  test("PLANT: a write tool without confirm sends nothing and returns the preview", async () => {
    for (const [name, args] of [
      ["foxing_edit_book", { book_id: "b1", title: "X" }],
      ["foxing_set_book_of_month", { action: "publish", botm_id: "m1" }],
      ["foxing_publish_club_pick", { pick_id: "p1", publish: false }],
    ] as const) {
      const out = await call(name, args);
      assert.equal(out.structuredContent?.confirmation_required, true);
      assert.match(out.content[0].text, /^Nothing was changed\./);
    }
    assert.equal(foxing.calls.length, 0);
  });

  test("PLANT: a token for other arguments or another tool is refused and sends nothing", async () => {
    const preview = await call("foxing_edit_book", { book_id: "b1", title: "X" });
    const token = preview.structuredContent?.confirm;
    const changed = await call("foxing_edit_book", { book_id: "b2", title: "X", confirm: token });
    const otherTool = await call("foxing_publish_club_pick", {
      pick_id: "b1",
      publish: true,
      confirm: token,
    });
    assert.equal(changed.isError, true);
    assert.equal(otherTool.isError, true);
    assert.equal(foxing.calls.length, 0);
  });
});

describe("cursors (T8)", () => {
  test("a cursor this server did not issue fails validation", () => {
    const schema = tool("foxing_find_user").config.inputSchema;
    assert.equal(schema.safeParse({ cursor: "10" }).success, false);
    assert.equal(schema.safeParse({ cursor: encodeOffsetCursor(10) }).success, true);
  });
});
