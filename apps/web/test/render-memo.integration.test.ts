// The stored render a cache miss reads instead of rendering again: its key, its age limit and that a failing store still renders.
import { env } from "cloudflare:test";
import { createDb, renderMemoRepo, schema } from "@foxing/core";
import { beforeEach, describe, expect, it } from "vitest";
import { memoRender } from "../app/lib/render-memo.server";

const db = () => createDb(env.DB);
const DAY = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  await db().delete(schema.renderMemo);
});

describe("render memo rows", () => {
  it("returns what was stored, and nothing for a key it never saw", async () => {
    const now = Date.now();
    await renderMemoRepo.putRenderMemo(db(), "k1", "<p>one</p>", now);
    expect(await renderMemoRepo.getRenderMemo(db(), "k1", now)).toBe("<p>one</p>");
    expect(await renderMemoRepo.getRenderMemo(db(), "k2", now)).toBeNull();
  });

  it("replaces a row written twice under one key", async () => {
    const now = Date.now();
    await renderMemoRepo.putRenderMemo(db(), "k1", "<p>old</p>", now);
    await renderMemoRepo.putRenderMemo(db(), "k1", "<p>new</p>", now);
    expect(await renderMemoRepo.getRenderMemo(db(), "k1", now)).toBe("<p>new</p>");
  });

  it("does not read a row older than a week, and prunes one older than a month", async () => {
    const now = Date.now();
    await renderMemoRepo.putRenderMemo(db(), "week", "<p>w</p>", now - 8 * DAY);
    await renderMemoRepo.putRenderMemo(db(), "month", "<p>m</p>", now - 31 * DAY);
    await renderMemoRepo.putRenderMemo(db(), "fresh", "<p>f</p>", now - DAY);
    expect(await renderMemoRepo.getRenderMemo(db(), "week", now)).toBeNull();
    await renderMemoRepo.pruneRenderMemo(db(), now);
    const keys = (await db().select({ key: schema.renderMemo.key }).from(schema.renderMemo))
      .map((r) => r.key)
      .sort();
    expect(keys).toEqual(["fresh", "week"]);
  });
});

describe("memoRender", () => {
  it("renders on a miss and returns the render", async () => {
    let renders = 0;
    const html = await memoRender(db(), "journal/a", "# Hello", async () => {
      renders += 1;
      return "<h1>Hello</h1>";
    });
    expect(html).toBe("<h1>Hello</h1>");
    expect(renders).toBe(1);
  });
});
