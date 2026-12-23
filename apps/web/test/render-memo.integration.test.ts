// The stored render a cache miss reads instead of rendering again: it is as fresh as the edge copy (a purge drops it, even one
// whose render began before the purge), expires with the edge copy's fresh day, and a failing store still renders.
import { env } from "cloudflare:test";
import { createDb, renderMemoRepo, schema } from "@foxing/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoRender } from "../app/lib/render-memo.server";
import { db, wipe } from "./test-api";

const DAY = 24 * 60 * 60 * 1000;

beforeEach(wipe);

describe("render memo rows", () => {
  it("returns what was stored under a suffix, and nothing for one it never saw", async () => {
    const now = Date.now();
    const first = await renderMemoRepo.readRenderMemo(db(), "s1", now);
    expect(first).toEqual({ generation: "0", html: null });
    await renderMemoRepo.writeRenderMemo(db(), first.generation, "s1", "<p>one</p>", now);
    expect((await renderMemoRepo.readRenderMemo(db(), "s1", now)).html).toBe("<p>one</p>");
    expect((await renderMemoRepo.readRenderMemo(db(), "s2", now)).html).toBeNull();
  });

  it("replaces a row written twice under one key", async () => {
    const now = Date.now();
    await renderMemoRepo.writeRenderMemo(db(), "0", "s1", "<p>old</p>", now);
    await renderMemoRepo.writeRenderMemo(db(), "0", "s1", "<p>new</p>", now);
    expect((await renderMemoRepo.readRenderMemo(db(), "s1", now)).html).toBe("<p>new</p>");
  });

  it("raises the generation on a purge, drops what was stored before it, and refuses a render that began before it", async () => {
    const now = Date.now();
    const before = await renderMemoRepo.readRenderMemo(db(), "s1", now);
    await renderMemoRepo.writeRenderMemo(db(), before.generation, "s1", "<p>b</p>", now);

    await renderMemoRepo.purgeRenderMemo(db(), now + 10);

    // A render that read the generation before the purge and wrote after it lands under the old generation.
    await renderMemoRepo.writeRenderMemo(db(), before.generation, "s2", "<p>late</p>", now);
    const after = await renderMemoRepo.readRenderMemo(db(), "s1", now + 20);
    expect(after).toEqual({ generation: "1", html: null });
    expect((await renderMemoRepo.readRenderMemo(db(), "s2", now + 20)).html).toBeNull();

    await renderMemoRepo.writeRenderMemo(db(), after.generation, "s1", "<p>a</p>", now + 20);
    expect((await renderMemoRepo.readRenderMemo(db(), "s1", now + 30)).html).toBe("<p>a</p>");
    await renderMemoRepo.purgeRenderMemo(db(), now + 40);
    expect((await renderMemoRepo.readRenderMemo(db(), "s1", now + 50)).generation).toBe("2");
  });

  it("deletes the rows of an earlier generation when it purges, and keeps the counter", async () => {
    const now = Date.now();
    await renderMemoRepo.writeRenderMemo(db(), "0", "s1", "<p>x</p>", now);
    await renderMemoRepo.purgeRenderMemo(db(), now);
    const keys = (await db().select({ key: schema.renderMemo.key }).from(schema.renderMemo)).map(
      (r) => r.key,
    );
    expect(keys).toEqual([renderMemoRepo.RENDER_MEMO_GENERATION_KEY]);
  });

  it("does not read a row older than the edge copy's fresh day, and prunes it", async () => {
    const now = Date.now();
    await renderMemoRepo.writeRenderMemo(db(), "0", "old", "<p>o</p>", now - DAY - 1000);
    await renderMemoRepo.writeRenderMemo(db(), "0", "fresh", "<p>f</p>", now - 1000);
    expect((await renderMemoRepo.readRenderMemo(db(), "old", now)).html).toBeNull();
    expect((await renderMemoRepo.readRenderMemo(db(), "fresh", now)).html).toBe("<p>f</p>");
    await renderMemoRepo.pruneRenderMemo(db(), now);
    const keys = (await db().select({ key: schema.renderMemo.key }).from(schema.renderMemo)).map(
      (r) => r.key,
    );
    expect(keys).toEqual(["0:fresh"]);
  });
});

describe("memoRender", () => {
  const stored = () => db().select().from(schema.renderMemo);

  it("still renders when the store cannot be read, and stores nothing then, or cannot be written", async () => {
    /** The local D1, refusing every statement that starts with `verb`. */
    const without = (verb: string) =>
      createDb({
        prepare: (query: string) => {
          if (query.trimStart().toLowerCase().startsWith(verb)) throw new Error("D1 is down");
          return env.DB.prepare(query);
        },
      } as D1Database);
    const warned = vi.spyOn(console, "warn");
    const lines = () => warned.mock.calls.map(([line]) => JSON.parse(String(line)));
    for (const [verb, step] of [
      ["select", "read"],
      ["insert", "write"],
    ]) {
      const render = async () => "<h1>Hi</h1>";
      expect(await memoRender(without(verb), "journal/a", "# Hi", "v1", render)).toBe(
        "<h1>Hi</h1>",
      );
      await vi.waitFor(() => expect(lines().at(-1)).toMatchObject({ step }));
      expect(await stored()).toEqual([]);
    }
    expect(warned).toHaveBeenCalledTimes(2);
    warned.mockRestore();
  });

  it("renders on a miss and returns the render", async () => {
    let renders = 0;
    const html = await memoRender(db(), "journal/a", "# Hello", "v1", async () => {
      renders += 1;
      return "<h1>Hello</h1>";
    });
    expect(html).toBe("<h1>Hello</h1>");
    expect(renders).toBe(1);
  });

  it("reads the stored render on the next call, renders again for a new deploy, and again after a purge", async () => {
    let renders = 0;
    const render = async () => {
      renders += 1;
      return "<h1>Hello</h1>";
    };
    await memoRender(db(), "journal/hit", "# Hello", "v1", render);
    await vi.waitFor(async () => expect(await stored()).toHaveLength(1));
    expect(await memoRender(db(), "journal/hit", "# Hello", "v1", render)).toBe("<h1>Hello</h1>");
    expect(renders).toBe(1);
    await memoRender(db(), "journal/hit", "# Hello", "v2", render);
    expect(renders).toBe(2);
    await renderMemoRepo.purgeRenderMemo(db(), Date.now());
    await memoRender(db(), "journal/hit", "# Hello", "v1", render);
    expect(renders).toBe(3);
  });
});
