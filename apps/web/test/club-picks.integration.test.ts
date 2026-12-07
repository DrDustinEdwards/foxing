import { env } from "cloudflare:test";
import { createDb, schema } from "@foxing/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runClubPicks } from "../app/lib/club-picks.server";
import { seedBook } from "./test-api";

const monthName = new Date().toLocaleString("en-US", { month: "long", timeZone: "UTC" });
const year = new Date().getUTCFullYear();
const page = `<table id="clublist"><tr><td>1</td><td>${monthName} ${year} Pick</td><td>Ann Patchett</td><td>Tom Lake</td></tr></table>`;

const picks = () =>
  env.DB.prepare("SELECT book_id FROM external_book_club_picks").all<{ book_id: string }>();
const bookBySlug = (slug: string) =>
  env.DB.prepare("SELECT id, title FROM books WHERE slug = ?")
    .bind(slug)
    .first<{ id: string; title: string }>();

describe("club picks from BookNotification", () => {
  beforeEach(async () => {
    const db = createDb(env.DB);
    await db.delete(schema.externalBookClubPicks);
    await db.delete(schema.books);
    await db.delete(schema.externalBookClubs);
    await env.DB.prepare(
      "INSERT INTO external_book_clubs (id, slug, name, short_name, sort_order, is_active, created_at) VALUES ('c1', 'oprah', 'Oprah', 'Oprah', 0, 1, 1)",
    ).run();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        String(url).includes("booknotification.com")
          ? new Response(page)
          : new Response("{}", { status: 404 }),
      ),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("publishes the pick against a new book", async () => {
    await runClubPicks(env as never);
    const book = await bookBySlug("tom-lake-patchett");
    expect(book?.title).toBe("Tom Lake");
    expect((await picks()).results.map((r) => r.book_id)).toEqual([book!.id]);
  });

  it("never attaches the pick to a different book that owns the slug", async () => {
    await seedBook("other", {
      title: "A Different Work",
      author: "Someone Else",
      slug: "tom-lake-patchett",
    });
    await runClubPicks(env as never);
    const [pick] = (await picks()).results;
    expect(pick.book_id).not.toBe("other");
    const own = await env.DB.prepare("SELECT title, slug FROM books WHERE id = ?")
      .bind(pick.book_id)
      .first<{ title: string; slug: string }>();
    expect(own?.title).toBe("Tom Lake");
    expect(own?.slug).toMatch(/^tom-lake-patchett-/);
  });

  it("adopts the row that owns the slug when it is the same work", async () => {
    await seedBook("same", {
      title: "Tom Lake",
      author: "Ann Patchett",
      slug: "tom-lake-patchett",
      source: "community",
    });
    // The title and author lookup finds it first, so no second row is made either way.
    await runClubPicks(env as never);
    expect((await picks()).results.map((r) => r.book_id)).toEqual(["same"]);
  });

  it("tries a slow club page again before giving up on it", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (!String(url).includes("booknotification.com"))
          return new Response("{}", { status: 404 });
        if (++calls === 1)
          throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
        return new Response(page);
      }),
    );
    await runClubPicks(env as never);
    expect(calls).toBe(2);
    expect((await picks()).results).toHaveLength(1);
  });

  it("keeps going past a club page that stays down, then fails the run naming it", async () => {
    await env.DB.prepare(
      "INSERT INTO external_book_clubs (id, slug, name, short_name, sort_order, is_active, created_at) VALUES ('c2', 'reese', 'Reese', 'Reese', 1, 1, 1)",
    ).run();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("oprahs-book-club")) return new Response("down", { status: 503 });
        return String(url).includes("booknotification.com")
          ? new Response(page)
          : new Response("{}", { status: 404 });
      }),
    );
    await expect(runClubPicks(env as never)).rejects.toThrow(
      /oprahs-book-club: BookNotification oprahs-book-club: 503/,
    );
    expect((await picks()).results).toHaveLength(1);
  });
});
