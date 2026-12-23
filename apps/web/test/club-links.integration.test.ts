import type * as W from "@foxing/types";
import { beforeEach, describe, expect, it } from "vitest";
import { schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { api, db, post, seedChapters, setRead, wipe } from "./reads-seed";
import { seedUser } from "./test-api";

const page = async (id: string, user?: string) =>
  (await api<W.BookClubMemberPage>(`/clubs/${id}`, { user })).body;
const patch = (id: string, user: string, body: object) =>
  api(`/clubs/${id}`, { method: "PATCH", user, body });

let id: string;

beforeEach(async () => {
  await wipe();
  for (const user of ["lead", "ann", "bob"]) await seedUser(user);
  await seedChapters("book", 2);
  const made = await post<{ club: W.BookClubCard }>("/clubs", "lead", { name: "Corner shop" });
  id = made.body.club.id;
  await post(`/join/${(await page(id, "lead")).leading?.joinCode}`, "ann");
});

describe("a book club's links", () => {
  it("says where to get the book it is reading, to members and to visitors", async () => {
    expect((await page(id, "ann")).getTheBook).toEqual([]);
    await post(`/clubs/${id}/reads`, "lead", { bookId: "book" });

    for (const viewer of ["ann", "bob"]) {
      const [book, ...more] = (await page(id, viewer)).getTheBook;
      expect(more).toEqual([]);
      expect(book.bookId).toBe("book");
      expect(book.links.map((l) => l.retailer)).toEqual(["bookshop", "amazon", "library"]);
    }
  });

  it("shows the club's own shop and site only once Foxing has verified the club", async () => {
    const links = {
      shopUrl: "https://bookshop.org/shop/corner",
      websiteUrl: "https://corner.example",
    };
    expect((await patch(id, "ann", links)).status).toBe(403);
    expect((await patch(id, "lead", { shopUrl: "javascript:alert(1)" })).status).toBe(422);
    expect((await patch(id, "lead", links)).status).toBe(200);

    // The leader sees what was typed; the page shows nothing yet.
    const before = await page(id, "lead");
    expect(before.leading).toMatchObject(links);
    expect(before.club).toMatchObject({ isVerified: false, shopUrl: null, websiteUrl: null });

    expect((await page(id, "bob")).club).toMatchObject({ shopUrl: null, websiteUrl: null });

    await setRead(id, { isVerified: true });
    expect((await page(id, "bob")).club).toMatchObject({ isVerified: true, ...links });

    expect((await patch(id, "lead", { shopUrl: null })).status).toBe(200);
    expect((await page(id, "ann")).club).toMatchObject({
      shopUrl: null,
      websiteUrl: links.websiteUrl,
    });
  });

  it("gives its leaders a file of members and a file of books, and nobody else", async () => {
    await post(`/clubs/${id}/reads`, "lead", { bookId: "book" });

    expect((await api(`/clubs/${id}/books.csv`)).status).toBe(401);
    for (const file of ["members.csv", "books.csv"]) {
      for (const user of ["ann", "bob"]) {
        expect((await api(`/clubs/${id}/${file}`, { user })).status).toBe(403);
      }
    }
    // A name a spreadsheet would run as a formula is written as text.
    await db()
      .update(schema.profiles)
      .set({ displayName: "=1+1" })
      .where(eq(schema.profiles.id, "ann"));

    const members = (await api(`/clubs/${id}/members.csv`, { user: "lead" })).text
      .trim()
      .split(/\r?\n/);
    expect(members[0]).toBe("name,username,role,joined");
    expect(members).toHaveLength(3);
    expect(members[1]).toMatch(/,leader,\d{4}-\d\d-\d\d$/);
    expect(members[2]).toMatch(/^'=1\+1,.*,member,\d{4}-\d\d-\d\d$/);
    expect(members.join("\n")).not.toContain("@");

    const books = (await api(`/clubs/${id}/books.csv`, { user: "lead" })).text
      .trim()
      .split(/\r?\n/);
    expect(books[0]).toBe("title,author,started,status");
    expect(books).toHaveLength(2);
    expect(books[1]).toMatch(/,reading$/);

    await db().update(schema.books).set({ title: "=SUM(A1)" }).where(eq(schema.books.id, "book"));
    const guarded = (await api(`/clubs/${id}/books.csv`, { user: "lead" })).text;
    expect(guarded.split(/\r?\n/)[1]).toMatch(/^'=SUM\(A1\),/);
  });
});
