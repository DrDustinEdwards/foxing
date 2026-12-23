import { env } from "cloudflare:test";
import { createDb, libraryRepo, schema, views } from "@foxing/core";
import { beforeEach, describe, expect, it } from "vitest";
import { seedAuthUser, seedBook } from "./test-api";

describe("library loader data", () => {
  beforeEach(async () => {
    const db = createDb(env.DB);
    await db.delete(schema.readingStreaks);
    await db.delete(schema.readingGoals);
    await db.delete(schema.customShelfBooks);
    await db.delete(schema.customShelves);
    await db.delete(schema.userBooks);
    await db.delete(schema.books);
    await db.delete(schema.user);
  });

  it("returns a reader's tracked books (never silently empty)", async () => {
    await seedAuthUser("u_lib");
    await seedBook("bk_lib", { slug: "the-tracked-book", title: "Middlemarch" });
    await createDb(env.DB).insert(schema.userBooks).values({
      id: "ub_1",
      userId: "u_lib",
      bookId: "bk_lib",
      status: "reading",
      progressPct: 42,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const library = await views.library(createDb(env.DB), "u_lib");
    expect(library).toHaveLength(1);
    expect(library[0]).toMatchObject({
      bookId: "bk_lib",
      status: "reading",
      slug: "the-tracked-book",
      title: "Middlemarch",
    });
  });

  it("shelf detail returns the shelf and its books for the owner", async () => {
    await seedAuthUser("u_shelf");
    await seedBook("bk_s1", { slug: "shelf-book-one" });
    const db = createDb(env.DB);
    const shelf = await libraryRepo.createShelf(db, "u_shelf", { name: "Winter reads" });
    await libraryRepo.addBookToShelf(db, "u_shelf", shelf.id, "bk_s1");

    const detail = await views.shelfDetail(db, "u_shelf", shelf.id);
    expect(detail?.shelf.name).toBe("Winter reads");
    expect(detail?.books.map((b) => b.slug)).toContain("shelf-book-one");

    // The book-page picker reads shelf membership via shelfIdsForBook.
    const ids = await libraryRepo.shelfIdsForBook(db, "u_shelf", "bk_s1");
    expect(ids).toContain(shelf.id);
  });

  it("shelf detail is null for a shelf the caller does not own", async () => {
    await seedAuthUser("u_owner");
    await seedAuthUser("u_other");
    const shelf = await libraryRepo.createShelf(createDb(env.DB), "u_owner", { name: "Private" });
    expect(await views.shelfDetail(createDb(env.DB), "u_other", shelf.id)).toBeNull();
  });
});
