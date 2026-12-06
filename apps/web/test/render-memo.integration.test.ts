// The stored render a cache miss reads instead of rendering again: it is as fresh as the edge copy (a purge drops it, even one
// that began before the purge), and a failing store still renders.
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
    expect(await renderMemoRepo.getRenderMemo(db(), "k1")).toBe("<p>one</p>");
    expect(await renderMemoRepo.getRenderMemo(db(), "k2")).toBeNull();
  });

  it("replaces a row written twice under one key", async () => {
    const now = Date.now();
    await renderMemoRepo.putRenderMemo(db(), "k1", "<p>old</p>", now);
    await renderMemoRepo.putRenderMemo(db(), "k1", "<p>new</p>", now);
    expect(await renderMemoRepo.getRenderMemo(db(), "k1")).toBe("<p>new</p>");
  });

  it("stops reading a row made before a purge, including one whose render began before it", async () => {
    const purgedAt = Date.now();
    await renderMemoRepo.putRenderMemo(db(), "before", "<p>b</p>", purgedAt - 1000);
    await renderMemoRepo.markRenderMemoPurged(db(), purgedAt);
    // A render that began before the write and finished after the purge is stamped with when it began.
    await renderMemoRepo.putRenderMemo(db(), "straddles", "<p>s</p>", purgedAt - 5);
    await renderMemoRepo.putRenderMemo(db(), "after", "<p>a</p>", purgedAt + 5);
    expect(await renderMemoRepo.getRenderMemo(db(), "before")).toBeNull();
    expect(await renderMemoRepo.getRenderMemo(db(), "straddles")).toBeNull();
    expect(await renderMemoRepo.getRenderMemo(db(), "after")).toBe("<p>a</p>");
  });

  it("moves the purge mark forward on a later purge", async () => {
    const now = Date.now();
    await renderMemoRepo.markRenderMemoPurged(db(), now);
    await renderMemoRepo.putRenderMemo(db(), "k", "<p>k</p>", now + 10);
    expect(await renderMemoRepo.getRenderMemo(db(), "k")).toBe("<p>k</p>");
    await renderMemoRepo.markRenderMemoPurged(db(), now + 20);
    expect(await renderMemoRepo.getRenderMemo(db(), "k")).toBeNull();
  });

  it("prunes rows older than a day to keep the table small, and never the purge mark", async () => {
    const now = Date.now();
    await renderMemoRepo.markRenderMemoPurged(db(), now - 2 * DAY);
    await renderMemoRepo.putRenderMemo(db(), "old", "<p>o</p>", now - DAY - 1000);
    await renderMemoRepo.putRenderMemo(db(), "fresh", "<p>f</p>", now - 1000);
    await renderMemoRepo.pruneRenderMemo(db(), now);
    const keys = (await db().select({ key: schema.renderMemo.key }).from(schema.renderMemo))
      .map((r) => r.key)
      .sort();
    expect(keys).toEqual(["fresh", renderMemoRepo.RENDER_MEMO_PURGE_KEY]);
  });
});

describe("memoRender", () => {
  it("renders on a miss and returns the render", async () => {
    let renders = 0;
    const html = await memoRender(db(), "journal/a", "# Hello", "v1", async () => {
      renders += 1;
      return "<h1>Hello</h1>";
    });
    expect(html).toBe("<h1>Hello</h1>");
    expect(renders).toBe(1);
  });

  it("reads the stored render on the next call, and renders again for a new deploy", async () => {
    let renders = 0;
    const render = async () => {
      renders += 1;
      return "<h1>Hello</h1>";
    };
    await memoRender(db(), "journal/hit", "# Hello", "v1", render);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await memoRender(db(), "journal/hit", "# Hello", "v1", render)).toBe("<h1>Hello</h1>");
    expect(renders).toBe(1);
    await memoRender(db(), "journal/hit", "# Hello", "v2", render);
    expect(renders).toBe(2);
  });
});
