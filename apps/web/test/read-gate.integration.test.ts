import { canOpenBookFile, chapterOpenFor, schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db, post, seedChapters, seedRead, setRead, setSeat, wipe } from "./reads-seed";
import { seedBook, seedUser } from "./test-api";

const open = (userId: string | null, bookId = "rel") => canOpenBookFile(db(), { userId, bookId });
const refused = (code: string) => ({ ok: false, code });
const ALL = { ok: true, openChapterIds: "all" };

// A release with three chapters: the first opened yesterday, the second opens tomorrow, the third has no date.
describe("the gate: who may open a book's files", () => {
  let read: string;

  beforeEach(async () => {
    await wipe();
    for (const id of ["writer", "co", "seated", "stranger", "elsewhere", "removed", "admin"]) {
      await seedUser(id);
    }
    await seedChapters("rel", 3, { slug: "r_rel", sourceType: "release", addedBy: "writer" });
    read = await seedRead("writer", "rel", [-1, 1, null]);
    for (const id of ["co", "seated", "removed"]) await post(`/reads/${read}/join`, id);
    await post(`/reads/${read}/seats/co/role`, "writer", { role: "moderator" });
    await post(`/reads/${read}/seats/removed/ban`, "writer");
    // Another read, of another book: a seat there opens nothing here.
    await seedChapters("classic", 2);
    const other = await seedRead("writer", "classic", [-1, -1]);
    await post(`/reads/${other}/join`, "elsewhere");
  });

  it("a classic is anyone's, signed in or not", async () => {
    expect(await open(null, "classic")).toEqual(ALL);
    expect(await open("stranger", "classic")).toEqual(ALL);
    expect(await chapterOpenFor(db(), { userId: null, bookId: "classic", chapterId: "x" })).toBe(
      true,
    );
  });

  it("an upload is its uploader's alone: not a stranger's, a leader's or an admin's", async () => {
    await seedBook("up", { slug: "u_up", sourceType: "upload", addedBy: "seated" });
    expect(await open("seated", "up")).toEqual(ALL);
    for (const who of [null, "stranger", "writer", "co", "admin"]) {
      expect(await open(who, "up")).toEqual(refused("seat_required"));
    }
    await db()
      .update(schema.books)
      .set({ fileStatus: "preparing" })
      .where(eq(schema.books.id, "up"));
    expect(await open("seated", "up")).toEqual(refused("file_preparing"));
  });

  it("a release: the allow and deny matrix", async () => {
    expect(await open(null)).toEqual(refused("seat_required")); // anonymous
    expect(await open("stranger")).toEqual(refused("seat_required"));
    expect(await open("elsewhere")).toEqual(refused("seat_required")); // a seat in another read
    expect(await open("removed")).toEqual(refused("seat_required")); // banned
    expect(await open("admin")).toEqual(refused("seat_required")); // an admin holds no seat by being one
    expect(await open("seated")).toEqual({ ok: true, openChapterIds: ["rel-1"] });
    expect(await open("co")).toEqual(ALL); // a co-leader sees unopened text
    expect(await open("writer")).toEqual(ALL); // the writer and leader
  });

  it("answers chapter by chapter for a seat", async () => {
    const at = (userId: string | null, chapterId: string) =>
      chapterOpenFor(db(), { userId, bookId: "rel", chapterId });
    expect(await at("seated", "rel-1")).toBe(true);
    expect(await at("seated", "rel-2")).toBe(false); // opens tomorrow
    expect(await at("seated", "rel-3")).toBe(false); // not dated
    expect(await at("stranger", "rel-1")).toBe(false);
    expect(await at(null, "rel-1")).toBe(false);
    expect(await at("writer", "rel-3")).toBe(true);
  });

  it("an unpaid, ended or left seat opens nothing; a past-due one still reads", async () => {
    await setSeat(read, "seated", { status: "pending_payment" });
    expect(await open("seated")).toEqual(refused("payment_required"));
    for (const status of ["ended", "left", "requested", "waitlisted", "invited"]) {
      await setSeat(read, "seated", { status });
      expect(await open("seated")).toEqual(refused("seat_required"));
    }
    await setSeat(read, "seated", { status: "past_due" });
    expect(await open("seated")).toEqual({ ok: true, openChapterIds: ["rel-1"] });
  });

  it("a chapter whose text is not ready stays closed, and a self-paced read opens every ready one", async () => {
    await db()
      .update(schema.bookChapters)
      .set({ status: "draft" })
      .where(eq(schema.bookChapters.id, "rel-1"));
    expect(await open("seated")).toEqual(refused("chapter_closed"));
    await setRead(read, { selfPaced: true });
    expect(
      await chapterOpenFor(db(), { userId: "seated", bookId: "rel", chapterId: "rel-1" }),
    ).toBe(false);
    for (const chapterId of ["rel-2", "rel-3"]) {
      expect(await chapterOpenFor(db(), { userId: "seated", bookId: "rel", chapterId })).toBe(true);
    }
  });

  it("a draft read opens nothing to an invited or seated reader", async () => {
    await setRead(read, { publishedAt: null });
    expect(await open("seated")).toEqual(refused("seat_required"));
    expect(await open("co")).toEqual(ALL);
  });

  it("a writer's withdrawal keeps the files for its seats; an admin's closes them to everyone", async () => {
    const withdraw = (withdrawnBy: string) =>
      db()
        .update(schema.books)
        .set({ withdrawnAt: new Date(), withdrawnBy })
        .where(eq(schema.books.id, "rel"));
    await withdraw("writer");
    expect(await open("seated")).toEqual({ ok: true, openChapterIds: ["rel-1"] });
    await withdraw("admin");
    for (const who of ["seated", "co", "writer"]) {
      expect(await open(who)).toEqual(refused("seat_required"));
    }
  });

  it("a book that does not exist answers as one the person has no seat for", async () => {
    expect(await open("writer", "nope")).toEqual(refused("seat_required"));
  });

  it("an upload can never be a read's book, nor can someone else's release", async () => {
    await seedBook("up", { slug: "u_up", sourceType: "upload", addedBy: "seated" });
    const body = { title: "Mine", timezone: "UTC" };
    expect((await post("/reads", "seated", { ...body, bookId: "up" })).status).toBe(404);
    expect((await post("/reads", "seated", { ...body, bookId: "rel" })).status).toBe(404);
    expect((await post("/reads", "writer", { ...body, bookId: "rel" })).status).toBe(201);
  });
});
