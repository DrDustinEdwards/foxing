import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminRepo, catalogRepo } from "@foxing/core";
import { runClubPicks } from "../app/lib/club-picks.server";
import { db, seedBook, wipe } from "./test-api";

const monthName = new Date().toLocaleString("en-US", { month: "long", timeZone: "UTC" });
const year = new Date().getUTCFullYear();
const page = `<table id="clublist"><tr><td>1</td><td>${monthName} ${year} Pick</td><td>Ann Patchett</td><td>Tom Lake</td></tr></table>`;

const picks = () =>
  env.DB.prepare("SELECT book_id, is_published FROM external_book_club_picks").all<{
    book_id: string;
    is_published: number;
  }>();
const bookBySlug = (slug: string) =>
  env.DB.prepare("SELECT id, title FROM books WHERE slug = ?")
    .bind(slug)
    .first<{ id: string; title: string }>();

describe("club picks from BookNotification", () => {
  beforeEach(async () => {
    await wipe();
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

  it("keeps the pick unpublished, for review, against a new book", async () => {
    await runClubPicks(env as never);
    const book = await bookBySlug("tom-lake-patchett");
    expect(book?.title).toBe("Tom Lake");
    expect((await picks()).results).toEqual([{ book_id: book!.id, is_published: 0 }]);
    await runClubPicks(env as never);
    expect((await picks()).results).toHaveLength(1);
  });

  it("keeps one pick a month when two runs find it at once", async () => {
    await seedBook("tl", { title: "Tom Lake", author: "Ann Patchett" });
    const found = { clubId: "c1", month: 5, year, title: "Tom Lake", author: "Ann Patchett" };
    const add = () => adminRepo.addFoundPick(db(), { ...found, notes: "" });
    expect((await Promise.all([add(), add()])).sort()).toEqual([false, true]);
    expect((await picks()).results).toHaveLength(1);
  });

  it("stores a cover only when the bytes are a picture", async () => {
    let bytes = new Uint8Array(2048);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("booknotification.com")) return new Response(page);
        if (String(url).includes("googleapis.com"))
          return Response.json({
            items: [
              { volumeInfo: { imageLinks: { thumbnail: "http://books.google.com/c?zoom=1" } } },
            ],
          });
        // Google names its picture over plain http; it is asked for over https.
        return url === "https://books.google.com/c?zoom=3"
          ? new Response(bytes)
          : new Response(null, { status: 404 });
      }),
    );
    const cover = async () =>
      (await env.DB.prepare("SELECT cover_url FROM books").first<{ cover_url: string | null }>())
        ?.cover_url;
    const noMemory = { ...env, APP_KV: undefined } as never;
    await runClubPicks(noMemory);
    expect(await cover()).toBeNull();
    bytes = new Uint8Array(2048);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await runClubPicks(noMemory);
    expect(await cover()).toMatch(/\/tom-lake-patchett\.png$/);
    const stored = await env.COVERS.head("tom-lake-patchett.png");
    expect(stored?.httpMetadata?.contentType).toBe("image/png");
  });

  it("takes Open Library's cover when Google has no picture to give", async () => {
    const png = new Uint8Array(2048);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("booknotification.com")) return new Response(page);
        if (url.includes("googleapis.com"))
          return Response.json({
            items: [{ volumeInfo: { imageLinks: { thumbnail: "https://img.test/c?zoom=1" } } }],
          });
        if (url.includes("search.json")) return Response.json({ docs: [{ cover_i: 7 }] });
        return url === "https://covers.openlibrary.org/b/id/7-L.jpg"
          ? new Response(png)
          : new Response("no picture");
      }),
    );
    await runClubPicks({ ...env, APP_KV: undefined } as never);
    expect(await env.COVERS.head("tom-lake-patchett.png")).not.toBeNull();
    // An address on a host that is not a catalog's is never asked for.
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("img.test"))).toBe(
      false,
    );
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

  it("reuses a book Foxing already has", async () => {
    await seedBook("same", {
      title: "Tom Lake",
      author: "Ann Patchett",
      slug: "tom-lake-patchett",
      source: "community",
    });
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

  it("lists only the clubs with a published pick", async () => {
    await seedBook("open");
    await env.DB.prepare(
      "INSERT INTO external_book_club_picks (id, club_id, book_id, is_published, created_at, updated_at) VALUES ('p1', 'c1', 'open', 0, 1, 1)",
    ).run();
    expect(await catalogRepo.listExternalClubs(db())).toEqual([]);
    await env.DB.prepare("UPDATE external_book_club_picks SET is_published = 1").run();
    expect(await catalogRepo.listExternalClubs(db())).toMatchObject([
      { slug: "oprah", pickCount: 1 },
    ]);
  });

  it("shows a club's page the published picks whose book anyone may see", async () => {
    await seedBook("open");
    await seedBook("hidden", { sourceType: "upload" });
    await env.DB.prepare(
      "INSERT INTO external_book_club_picks (id, club_id, book_id, is_published, created_at, updated_at) VALUES ('p1', 'c1', 'open', 1, 1, 1), ('p2', 'c1', 'hidden', 1, 1, 1), ('p3', 'c1', NULL, 1, 1, 1)",
    ).run();
    const club = await catalogRepo.getClubBySlug(db(), "oprah");
    expect(club?.picks.map((p) => p.book.slug)).toEqual(["book-open"]);
    expect(club?.pickCount).toBe(1);
  });
});
