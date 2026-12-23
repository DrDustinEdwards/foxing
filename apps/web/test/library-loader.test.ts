import { env } from "cloudflare:test";
import { libraryRepo, schema, views } from "@foxing/core";
import { beforeEach, describe, expect, it } from "vitest";
import { loadLibraryData } from "../app/lib/library.server";
import { seedAuthUser, seedBook, db, wipe } from "./test-api";

// The loader reads core in-process, so tracked books must come back.
beforeEach(wipe);

describe("library loader data", () => {
  it("returns a reader's tracked books (never silently empty)", async () => {
    await seedAuthUser("u_lib");
    await seedBook("bk_lib", { slug: "the-tracked-book", title: "Middlemarch" });
    await db()
      .insert(schema.userBooks)
      .values({ userId: "u_lib", bookId: "bk_lib", status: "reading", progressPct: 42 });

    const data = await loadLibraryData(env as never, "u_lib");
    expect(data.library).toHaveLength(1);
    expect(data.library[0]).toMatchObject({
      bookId: "bk_lib",
      status: "reading",
      slug: "the-tracked-book",
      title: "Middlemarch",
    });
  });

  it("returns empty structures (not an error) when nothing is tracked", async () => {
    await seedAuthUser("u_empty");
    const data = await loadLibraryData(env as never, "u_empty");
    expect(data.library).toEqual([]);
    expect(data.shelves).toEqual([]);
    expect(data.goals).toEqual([]);
    expect(data.streak.currentStreak).toBe(0);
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
