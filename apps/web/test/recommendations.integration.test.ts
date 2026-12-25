import { env } from "cloudflare:test";
import { companion, getRecommendations, schema } from "@foxing/core";
import type { StructuredCaller } from "@foxing/core";
import type * as W from "@foxing/types";
import { inArray } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { suggestedBooks } from "../app/lib/recommendations.server";
import { callApi, json, seedBook, seedUser, db, testApi, wipe } from "./test-api";

const stubCaller =
  (value: unknown): StructuredCaller =>
  async () => ({ value, usage: { ...companion.emptyUsage(), input: 20, output: 40 } });

/** A readable book with a cover, whose place in the ranking its rating decides. */
const seedRated = (
  id: string,
  weightedRating: number,
  ratingCount: number,
  extra: Parameters<typeof seedBook>[1] = {},
) =>
  seedBook(id, {
    epubUrl: `https://epub/${id}`,
    coverUrl: `https://cover/${id}`,
    weightedRating,
    ratingCount,
    ...extra,
  });

describe("getRecommendations - data tiers (no AI)", () => {
  beforeEach(async () => {
    await wipe();
    for (let i = 0; i < 12; i++) {
      await seedRated(`b${i}`, 2 + (i % 4), 5 + i);
    }
    await seedRated("shelley-extra", 3, 10, { author: "Mary Shelley", subjects: ["Gothic"] });
    await seedRated("no-epub", 3, 10, { epubUrl: null });
    await seedRated("community", 3, 10, { sourceType: "community" });
  });

  it("returns a full data page for a zero-history free reader (no AI, no crash)", async () => {
    await seedUser("zero", "free", { favoriteGenres: null });
    const set = await getRecommendations(db(), "zero", { caller: null, kv: env.APP_KV });

    expect(set.isPlus).toBe(false);
    expect(set.aiPersonalized).toBe(false);
    // Every book that can be read, once: not the one with no file, nor a reader's own listing.
    const readable = [...Array.from({ length: 12 }, (_, i) => `b${i}`), "shelley-extra"];
    expect(set.recommendations.map((r) => r.bookId).sort()).toEqual(readable.sort());
    expect(set.recommendations.every((r) => r.reason.length > 0)).toBe(true);
  });

  it("never recommends a book already in the reader's library (any status)", async () => {
    await seedUser("owner", "free", { favoriteGenres: null });
    await db().insert(schema.userBooks).values({
      id: "ub1",
      userId: "owner",
      bookId: "b3",
      status: "want",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const set = await getRecommendations(db(), "owner", { caller: null, kv: env.APP_KV });
    expect(set.recommendations.map((r) => r.bookId)).not.toContain("b3");
  });

  it("boosts a returning author from reading history with a 'More from' reason", async () => {
    await seedUser("hist", "free", { favoriteGenres: null });
    await db()
      .insert(schema.userBooks)
      .values(["b0", "b1"].map((bookId) => ({ userId: "hist", bookId, status: "finished" })));
    await db()
      .update(schema.books)
      .set({ author: "Mary Shelley" })
      .where(inArray(schema.books.id, ["b0", "b1"]));

    const set = await getRecommendations(db(), "hist", { caller: null, kv: env.APP_KV });
    // Ahead of the books rated above it.
    const [first] = set.recommendations;
    expect(first.bookId).toBe("shelley-extra");
    expect(first.reason).toContain("Mary Shelley");
    expect(set.recommendations.map((r) => r.bookId)).not.toContain("b0");
  });
});

describe("getRecommendations - null genres + large pool (D1 param-cap regression)", () => {
  // Local D1 refuses more than 100 bound parameters, as production does, so an award lookup that is not cut into chunks fails here.
  beforeEach(async () => {
    await wipe();
    for (let i = 0; i < 250; i++) {
      await seedRated(`p${String(i).padStart(3, "0")}`, 2 + (i % 4), 1 + i);
    }
    for (const i of [5, 95, 140, 205, 245]) {
      await db()
        .insert(schema.bookAwards)
        .values({
          id: `aw-${i}`,
          bookId: `p${String(i).padStart(3, "0")}`,
          awardSlug: "hugo",
          awardName: "Hugo",
          distinction: "winner",
          scope: "global",
          createdAt: new Date(),
        });
    }
  });

  it("returns the full starter set for a NULL favorite_genres user and never throws", async () => {
    await seedUser("newbie", "free", { favoriteGenres: null });
    const set = await getRecommendations(db(), "newbie", { caller: null, kv: env.APP_KV });

    expect(set.isPlus).toBe(false);
    expect(set.aiPersonalized).toBe(false);
    expect(set.recommendations.length).toBe(16);
    expect(set.recommendations.every((r) => r.reason.length > 0)).toBe(true);
    expect(set.recommendations.some((r) => r.reason.startsWith("Award winner"))).toBe(true);
  });
});

describe("getRecommendations - AI tier (Plus, stubbed)", () => {
  beforeEach(async () => {
    await wipe();
    for (let i = 0; i < 10; i++) {
      await seedRated(`b${i}`, 3 + (i % 2), 10 + i);
    }
    await env.APP_KV.delete("recs:plus-ok");
    await env.APP_KV.delete("recs:plus-bad");
  });

  it("uses the AI selection + reasons when the model returns valid JSON, and a data reason for one that fails the prose check", async () => {
    await seedUser("plus-ok", "plus", { favoriteGenres: ["Gothic"], aiConsentAt: new Date() });
    const selection = {
      picks: Array.from({ length: 8 }, (_, i) => ({
        book_id: `b${i}`,
        reason: i === 1 ? "As an AI language model, I cannot pick books" : `AI reason ${i}`,
      })),
    };
    const set = await getRecommendations(db(), "plus-ok", {
      caller: stubCaller(selection),
      kv: env.APP_KV,
    });

    expect(set.isPlus).toBe(true);
    expect(set.aiPersonalized).toBe(true);
    expect(set.recommendations[0].reason).toBe("AI reason 0");
    // With no caller (the page's own load) the kept picks are read, and nothing is asked.
    const kept = await getRecommendations(db(), "plus-ok", { caller: null, kv: env.APP_KV });
    expect(kept).toEqual(set);
    await env.APP_KV.delete("recs:plus-ok");
    const none = await getRecommendations(db(), "plus-ok", { caller: null, kv: env.APP_KV });
    expect(none).toMatchObject({ aiPersonalized: false, canAsk: true });
    expect(await env.APP_KV.get("recs:plus-ok")).toBeNull();
    // A reason that fails the prose check never reaches the reader.
    const second = set.recommendations.find((r) => r.bookId === "b1");
    expect(second?.reason).toBeTruthy();
    expect(second?.reason).not.toContain("language model");
  });

  it("falls back to the data ranking silently when the model call fails", async () => {
    await seedUser("plus-bad", "plus", { favoriteGenres: ["Gothic"], aiConsentAt: new Date() });
    const set = await getRecommendations(db(), "plus-bad", {
      caller: async () => {
        throw new Error("The model call did not finish (invalid_output).");
      },
      kv: env.APP_KV,
    });

    expect(set.isPlus).toBe(true);
    expect(set.aiPersonalized).toBe(false);
    expect(set.recommendations.length).toBeGreaterThan(0);
  });
});

describe("recommendations and the reader's yes to AI help", () => {
  const selection = {
    picks: Array.from({ length: 8 }, (_, i) => ({ book_id: `b${i}`, reason: `AI reason ${i}` })),
  };
  let asked = 0;
  const caller: StructuredCaller = (...args) => {
    asked++;
    return stubCaller(selection)(...args);
  };
  const app = testApi({ resolveStructuredCaller: () => caller });
  const ask = async (method: string, path = "/recommendations") =>
    json<W.Recommendations>(await callApi(app, path, { method, user: "plus-new" }));

  beforeEach(async () => {
    await wipe();
    asked = 0;
    for (let i = 0; i < 10; i++) await seedRated(`b${i}`, 3 + (i % 2), 10 + i);
    await env.APP_KV.delete("recs:plus-new");
    await seedUser("plus-new", "plus", { favoriteGenres: ["Gothic"] });
  });

  it("sends nothing of a Plus reader's to the model until they have agreed, the rule the Ask panel keeps", async () => {
    for (const [method, path] of [
      ["GET", "/recommendations"],
      ["POST", "/recommendations"],
    ]) {
      const set = await ask(method, path);
      expect(set).toMatchObject({ aiPersonalized: false, canAsk: false, consentRequired: true });
      expect(set.recommendations.length).toBeGreaterThan(0);
    }
    expect(asked).toBe(0);

    await callApi(app, "/companion/consent", { method: "POST", user: "plus-new" });
    // A GET never asks: it says a POST would.
    expect(await ask("GET")).toMatchObject({ canAsk: true, consentRequired: false });
    expect(await ask("GET", "/recommendations?refresh=1")).toMatchObject({ canAsk: true });
    expect(asked).toBe(0);
    expect(await ask("POST")).toMatchObject({ aiPersonalized: true, consentRequired: false });
    expect(asked).toBe(1);
    expect(await ask("GET")).toMatchObject({ aiPersonalized: true, canAsk: false });
    expect(asked).toBe(1);
  });
});

describe("Today's suggestions", () => {
  beforeEach(async () => {
    await wipe();
    for (let i = 0; i < 3; i++) await seedRated(`b${i}`, 3, 10);
  });

  it("keeps Today's suggestions for a reader and gives none when the lookup fails", async () => {
    await seedUser("today", "free", { favoriteGenres: null });
    await env.APP_KV.delete("today-suggested:today");
    const first = await suggestedBooks(env as never, "today");
    expect(first.length).toBeGreaterThan(0);
    expect(await env.APP_KV.get("today-suggested:today", "json")).toEqual(first);

    await env.APP_KV.put("today-suggested:today", JSON.stringify(first.slice(0, 1)));
    expect(await suggestedBooks(env as never, "today")).toEqual(first.slice(0, 1));

    expect(await suggestedBooks({ ...env, DB: undefined } as never, "nobody")).toEqual([]);
  });
});
