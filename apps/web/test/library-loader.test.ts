import { goalIsCurrent } from "@foxing/client";
import { libraryRepo, localDate, schema, views } from "@foxing/core";
import { beforeEach, describe, expect, it } from "vitest";
import { db, seedAuthUser, seedBook, wipe } from "./test-api";

beforeEach(wipe);

describe("library loader data", () => {
  it("returns a reader's tracked books (never silently empty)", async () => {
    await seedAuthUser("u_lib");
    await seedBook("bk_lib", { slug: "the-tracked-book", title: "Middlemarch" });
    await db()
      .insert(schema.userBooks)
      .values({ userId: "u_lib", bookId: "bk_lib", status: "reading", progressPct: 42 });

    const library = await views.library(db(), "u_lib", { status: "reading" });
    expect(library).toMatchObject({ counts: { reading: 1 }, nextCursor: null });
    expect(library.books).toHaveLength(1);
    expect(library.books[0]).toMatchObject({
      bookId: "bk_lib",
      status: "reading",
      slug: "the-tracked-book",
      title: "Middlemarch",
    });
  });

  it("comes a page at a time, in the order asked for, with every status counted", async () => {
    await seedAuthUser("u_many");
    const ids = Array.from({ length: 61 }, (_, i) => `bk_${String(i).padStart(2, "0")}`);
    for (const id of ids) await seedBook(id, { slug: id, title: `Title ${id}` });
    await seedBook("bk_done", { slug: "bk-done" });
    for (const id of ids)
      await db().insert(schema.userBooks).values({ userId: "u_many", bookId: id, status: "want" });
    await db()
      .insert(schema.userBooks)
      .values({ userId: "u_many", bookId: "bk_done", status: "finished" });

    const query = { status: "want", sort: "title" } as const;
    const first = await views.library(db(), "u_many", query);
    expect(first.counts).toEqual({ want: 61, finished: 1 });
    const rest = await views.library(db(), "u_many", { ...query, cursor: first.nextCursor! });
    expect(rest.nextCursor).toBeNull();
    expect([...first.books, ...rest.books].map((b) => b.bookId)).toEqual(ids);
    expect((await libraryRepo.libraryStatuses(db(), "u_many")).bk_done).toBe("finished");
  });
});

describe("shelf detail", () => {
  it("returns the shelf and its books for the owner", async () => {
    await seedAuthUser("u_shelf");
    await seedBook("bk_s1", { slug: "shelf-book-one" });
    const shelf = await libraryRepo.createShelf(db(), "u_shelf", { name: "Winter reads" });
    await libraryRepo.addBookToShelf(db(), "u_shelf", shelf.id, "bk_s1");

    const detail = await views.shelfDetail(db(), "u_shelf", shelf.id);
    expect(detail?.shelf.name).toBe("Winter reads");
    expect(detail?.books.map((b) => b.slug)).toContain("shelf-book-one");

    // The book-page picker reads shelf membership via shelfIdsForBook.
    const ids = await libraryRepo.shelfIdsForBook(db(), "u_shelf", "bk_s1");
    expect(ids).toContain(shelf.id);
  });

  it("is null for a shelf the caller does not own", async () => {
    await seedAuthUser("u_owner");
    await seedAuthUser("u_other");
    const shelf = await libraryRepo.createShelf(db(), "u_owner", { name: "Private" });
    expect(await views.shelfDetail(db(), "u_other", shelf.id)).toBeNull();
  });
});

describe("the goals on /stats", () => {
  it("keeps this year's goal through the reader's own New Year's Eve", () => {
    // 11:30 pm on December 31 in Chicago is already January 1 in UTC.
    const at = Date.parse("2027-01-01T05:30:00Z");
    const goal = { periodType: "year", year: 2026 };
    expect(goalIsCurrent(goal, new Date(at))).toBe(false);
    expect(goalIsCurrent(goal, localDate(at, "America/Chicago"))).toBe(true);
    expect(
      goalIsCurrent(
        { periodType: "month", year: 2026, month: 12 },
        localDate(at, "America/Chicago"),
      ),
    ).toBe(true);
  });
});
