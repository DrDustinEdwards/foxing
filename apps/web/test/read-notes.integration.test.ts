import { env } from "cloudflare:test";
import {
  bookNotes,
  chapterNotes,
  createDb,
  myNotes,
  pinNote,
  profilesRepo,
  readGate,
  removeNote,
  saveNote,
  schema,
  updateNote,
} from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { seedBook, seedUser } from "./test-api";

const db = () => createDb(env.DB);
const HOUR = 3_600_000;
const NOW = new Date();
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR);
const at = (chapter: number, progression: number, highlight = "a passage") => ({
  href: `c${chapter}.xhtml`,
  type: "application/xhtml+xml",
  locations: { progression },
  text: { highlight },
});

let ids: string[];
let n = 0;
const profile = async (id: string) => (await profilesRepo.getProfileById(db(), id))!;
const save = async (
  user: string,
  input: Partial<Parameters<typeof saveNote>[2]>,
  opts: Parameters<typeof saveNote>[3] = {},
) =>
  saveNote(
    db(),
    await profile(user),
    { id: `n${++n}`, type: "note", bookId: "rel", body: "A thought", ...input },
    opts,
  );
const shared = (user: string, chapter: number, progression: number, extra = {}) =>
  save(user, { visibility: "read", readId: "read", locator: at(chapter, progression), ...extra });

async function finish(userId: string, chapterId: string) {
  const [trip] = await db()
    .insert(schema.readThroughs)
    .values({ userId, bookId: "rel", startedAt: ago(30) })
    .returning({ id: schema.readThroughs.id });
  await db()
    .insert(schema.readerChapters)
    .values({
      readThroughId: trip.id,
      chapterId,
      userId,
      bookId: "rel",
      reachedAt: ago(20),
      finishedAt: ago(10),
      source: "done",
    });
}

/** A release of three one-file chapters in a published read: chapter 1 open, chapter 2 opens tomorrow, 3 has no date. */
beforeEach(async () => {
  const d = db();
  await d.delete(schema.clubs);
  await d.delete(schema.books);
  await d.delete(schema.profiles);
  await d.delete(schema.user);
  for (const id of ["writer", "co", "reader", "slow", "gone", "stranger"]) await seedUser(id);
  await seedBook("rel", { slug: "r_rel", sourceType: "release", addedBy: "writer" });
  await seedBook("classic");
  const chapters = await d
    .insert(schema.bookChapters)
    .values(
      [0, 1, 2].map((i) => ({
        bookId: "rel",
        position: i,
        title: `Chapter ${i + 1}`,
        href: `c${i}.xhtml`,
        spans: [{ href: `c${i}.xhtml`, from: 0, to: 1, weight: 100 }],
      })),
    )
    .returning({ id: schema.bookChapters.id });
  ids = chapters.map((c) => c.id);
  await d.insert(schema.clubs).values({
    id: "read",
    name: "A read",
    creatorId: "writer",
    currentBookId: "rel",
    publishedAt: ago(48),
  });
  await d.insert(schema.readChapters).values([
    { clubId: "read", chapterId: ids[0], position: 0, opensAt: ago(24) },
    { clubId: "read", chapterId: ids[1], position: 1, opensAt: ago(-24) },
    { clubId: "read", chapterId: ids[2], position: 2, opensAt: null },
  ]);
  await d.insert(schema.clubMembers).values([
    { clubId: "read", userId: "writer", role: "owner" },
    { clubId: "read", userId: "co", role: "moderator" },
    { clubId: "read", userId: "reader" },
    { clubId: "read", userId: "slow" },
    { clubId: "read", userId: "gone", status: "ended" },
  ]);
});

describe("saving a note", () => {
  it("works the chapter out from the position, and shares with a read only through the gate", async () => {
    const mine = await save("reader", { locator: at(0, 0.4) });
    expect(mine.note).toMatchObject({
      visibility: "private",
      readId: null,
      chapterId: ids[0],
      quote: "a passage",
    });
    const open = await shared("reader", 0, 0.5);
    expect(open.note).toMatchObject({ visibility: "read", readId: "read", chapterId: ids[0] });
    expect(open.shared).toEqual({ readId: "read", chapterId: ids[0] });

    // Chapter 2 has not opened: a seat cannot write there, the leaders can.
    await expect(shared("reader", 1, 0.5)).rejects.toMatchObject({ status: 403 });
    expect((await shared("co", 1, 0.5)).note.visibility).toBe("read");
    // No seat, no book.
    await expect(save("stranger", { locator: at(0, 0.1) })).rejects.toMatchObject({ status: 404 });
    await expect(shared("gone", 0, 0.1)).rejects.toMatchObject({ status: 404 });
  });

  it("saves a note once however often it is sent, and never over another person's", async () => {
    const first = await save("reader", { id: "same", body: "One" });
    const again = await save("reader", { id: "same", body: "Two" });
    expect(again.note.body).toBe("One");
    expect(again.note.id).toBe(first.note.id);
    await expect(save("slow", { id: "same" })).rejects.toMatchObject({ status: 409 });
  });

  it("keeps a queued note private, and says why, where online it would be refused", async () => {
    const queued = { queued: true };
    expect((await shared("reader", 1, 0.5, {}).catch(() => null)) ?? null).toBeNull();
    const closed = await save(
      "reader",
      { visibility: "read", readId: "read", locator: at(1, 0.5) },
      queued,
    );
    expect([closed.note.visibility, closed.keptPrivate]).toEqual(["private", "chapter_closed"]);
    const ended = await save(
      "gone",
      { visibility: "read", readId: "read", locator: at(0, 0.5) },
      queued,
    );
    expect([ended.note.visibility, ended.keptPrivate]).toEqual(["private", "seat_ended"]);
    const old = await save("reader", { visibility: "friends", locator: at(0, 0.5) }, queued);
    expect([old.note.visibility, old.keptPrivate]).toEqual(["private", "unknown_visibility"]);
  });

  it("lets a note be public on a classic only", async () => {
    await expect(save("reader", { visibility: "public" })).rejects.toMatchObject({ status: 422 });
    const onClassic = await save("reader", { bookId: "classic", visibility: "public" });
    expect(onClassic.note.visibility).toBe("public");
  });

  it("takes a named chapter only when there is no position, and only one of the book's", async () => {
    const typed = await save("reader", {
      visibility: "read",
      readId: "read",
      chapterId: ids[0],
      quote: "typed from my own copy",
    });
    expect(typed.note).toMatchObject({ chapterId: ids[0], quote: "typed from my own copy" });
    await expect(save("reader", { chapterId: "nope" })).rejects.toMatchObject({ status: 422 });
  });
});

describe("a chapter's notes", () => {
  it("show the leaders' with the guidance and the group's once the reader has finished, in book order", async () => {
    await shared("writer", 0, 0.9, { body: "Leader, late in the chapter" });
    await shared("co", 0, 0.1, { body: "Co-leader, early" });
    await shared("reader", 0, 0.8, { body: "Reader, late" });
    const early = await shared("slow", 0, 0.2, { body: "Slow, early" });
    await finish("reader", ids[0]);

    const gate = async (user: string) => (await readGate(db(), user, "read"))!;
    const slow = await chapterNotes(db(), "slow", await gate("slow"), ids[0]);
    expect(slow.leader!.map((x) => x.body)).toEqual([
      "Co-leader, early",
      "Leader, late in the chapter",
    ]);
    expect(slow.group).toBeNull();

    const reader = await chapterNotes(db(), "reader", await gate("reader"), ids[0]);
    expect(reader.group!.notes.map((x) => x.body)).toEqual(["Slow, early", "Reader, late"]);
    expect(reader.group!.nextCursor).toBeNull();

    // An answer sits under its note; a pinned note comes first.
    await finish("slow", ids[0]);
    await save("slow", { parentId: reader.group!.notes[1].id, body: "An answer" });
    await pinNote(db(), "writer", reader.group!.notes[1].id, true);
    const after = await chapterNotes(db(), "reader", await gate("reader"), ids[0]);
    expect(after.group!.notes.map((x) => x.body)).toEqual([
      "Reader, late",
      "An answer",
      "Slow, early",
    ]);
    expect(after.group!.notes[0]).toMatchObject({ isPinned: true, replyCount: 1 });

    // A chapter that has not opened shows a seat nothing, not even the leaders' notes waiting there.
    await shared("co", 1, 0.5, { body: "Waiting" });
    expect(await chapterNotes(db(), "reader", await gate("reader"), ids[1])).toEqual({
      leader: null,
      group: null,
    });
    expect(early.note.author?.username).toBe("slow");
  });

  it("are taken down by a leader, deleted by their writer, and pinned by leaders only", async () => {
    const note = (await shared("reader", 0, 0.5)).note;
    await expect(pinNote(db(), "slow", note.id, true)).rejects.toMatchObject({ status: 404 });
    await expect(removeNote(db(), "slow", note.id)).rejects.toMatchObject({ status: 404 });
    await removeNote(db(), "co", note.id, "Off topic");
    const [row] = await db()
      .select()
      .from(schema.annotations)
      .where(eq(schema.annotations.id, note.id));
    expect([row.removedBy, row.removedReason]).toEqual(["co", "Off topic"]);

    const own = (await shared("reader", 0, 0.6)).note;
    await removeNote(db(), "reader", own.id);
    expect(
      await db().select().from(schema.annotations).where(eq(schema.annotations.id, own.id)),
    ).toEqual([]);
  });

  it("go back through the gate when a private note is shared later", async () => {
    const closed = (await save("co", { locator: at(1, 0.5) })).note;
    const open = (await save("reader", { locator: at(0, 0.5) })).note;
    const now = await updateNote(db(), "reader", open.id, { visibility: "read", readId: "read" });
    expect(now!.note).toMatchObject({ visibility: "read", readId: "read" });
    expect(
      (await updateNote(db(), "reader", open.id, { visibility: "private" }))!.note.readId,
    ).toBeNull();
    expect(await updateNote(db(), "reader", closed.id, { body: "x" })).toBeNull();
  });
});

describe("the reader's layers and my notes", () => {
  it("give a book's notes by the gate, and a person's own across books newest first", async () => {
    await shared("writer", 0, 0.5, { body: "Guidance" });
    await shared("slow", 0, 0.5, { body: "Group talk" });
    await shared("co", 1, 0.5, { body: "Not open yet" });
    await save("reader", { locator: at(0, 0.3), body: "Mine" });
    await save("reader", { bookId: "classic", body: "On a classic" });
    const [book] = await db().select().from(schema.books).where(eq(schema.books.id, "rel"));

    const before = await bookNotes(db(), "reader", book, { read: "read" });
    expect(before.mine.map((x) => x.body)).toEqual(["Mine"]);
    expect(before.leader.map((x) => x.body)).toEqual(["Guidance"]);
    expect(before.group).toEqual([]);
    expect(before.popular).toEqual([]);

    await finish("reader", ids[0]);
    const after = await bookNotes(db(), "reader", book, { read: "read" });
    expect(after.group.map((x) => x.body)).toEqual(["Group talk"]);
    expect(after.leader.map((x) => x.body)).toEqual(["Guidance"]);
    await expect(bookNotes(db(), "reader", book, { read: "nope" })).rejects.toMatchObject({
      status: 404,
    });

    const mine = await myNotes(db(), "reader", {});
    expect(mine.notes.map((x) => x.body)).toEqual(["On a classic", "Mine"]);
    expect(mine.notes[1]).toMatchObject({ chapterTitle: "Chapter 1", book: { id: "rel" } });
  });
});
