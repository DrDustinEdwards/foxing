import {
  bookNotes,
  chapterNotes,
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
import { markChapter, seedPeople, seedRelease } from "./read-fixture";
import { callApi, seedBook, testApi, db, json } from "./test-api";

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

/** Chapter 1 open, chapter 2 opens tomorrow, 3 has no date; and a classic beside the release. */
beforeEach(async () => {
  await seedPeople(["writer", "co", "reader", "slow", "gone", "stranger"]);
  await seedBook("classic");
  ids = await seedRelease([
    { userId: "reader" },
    { userId: "slow" },
    { userId: "gone", status: "ended" },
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
    const old = await save("reader", { visibility: "club", locator: at(0, 0.5) }, queued);
    expect([old.note.visibility, old.keptPrivate]).toEqual(["private", "unknown_visibility"]);
  });

  it("shows a note for close friends to those friends, inside the book, once they reach its chapter", async () => {
    // "slow" names "reader" a close friend; "writer" is not one.
    await db().insert(schema.closeFriends).values({ userId: "slow", friendId: "reader" });
    const early = await save("slow", { visibility: "friends", locator: at(0, 0.5), body: "Early" });
    expect(early.note).toMatchObject({ visibility: "friends", readId: null, chapterId: ids[0] });
    await save("slow", { visibility: "friends", locator: at(1, 0.5), body: "Ahead" });
    const [book] = await db().select().from(schema.books).where(eq(schema.books.id, "rel"));
    const seen = async (user: string) =>
      (await bookNotes(db(), user, book, {})).friends.map((x) => x.body);

    // Nothing ahead of where the friend has got to.
    expect(await seen("reader")).toEqual([]);
    await markChapter("reader", ids[0]);
    expect(await seen("reader")).toEqual(["Early"]);
    expect(await seen("writer")).toEqual([]);
    // Close friends is one way: the friend's own notes are not shown back.
    await save("reader", { visibility: "friends", locator: at(0, 0.2), body: "Mine" });
    expect(await seen("slow")).toEqual([]);

    // The usual audience from Settings is used when a note names none.
    await db()
      .update(schema.profiles)
      .set({ visibility: { defaultAnnotation: "friends" } })
      .where(eq(schema.profiles.id, "slow"));
    expect((await save("slow", { locator: at(0, 0.6) })).note.visibility).toBe("friends");
    // Made private again, it is gone from the friend's book.
    await updateNote(db(), "slow", early.note.id, { visibility: "private" });
    expect(await seen("reader")).toEqual(["A thought"]);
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
    await markChapter("reader", ids[0]);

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
    await markChapter("slow", ids[0]);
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
    // A note kept private in a chapter that has not opened cannot be shared from there.
    const ahead = (await save("reader", { locator: at(1, 0.5) })).note;
    await expect(
      updateNote(db(), "reader", ahead.id, { visibility: "read", readId: "read" }),
    ).rejects.toMatchObject({ status: 403 });
    const [kept] = await db()
      .select()
      .from(schema.annotations)
      .where(eq(schema.annotations.id, ahead.id));
    expect(kept.visibility).toBe("private");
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
    // An answer to the leader's note waits for the chapter's talk, which finishing it opens.
    expect(before.talk).toEqual([]);
    const answer = {
      bookId: "rel",
      type: "comment" as const,
      parentId: before.leader[0].id,
      body: "Yes",
    };
    await expect(save("reader", answer)).rejects.toMatchObject({ status: 403 });
    expect((await bookNotes(db(), "reader", book, {})).talk).toBeNull();

    await markChapter("reader", ids[0]);
    const after = await bookNotes(db(), "reader", book, { read: "read" });
    expect(after.group.map((x) => x.body)).toEqual(["Group talk"]);
    expect(after.leader.map((x) => x.body)).toEqual(["Guidance"]);
    expect(after.talk).toEqual([ids[0]]);
    expect((await save("reader", answer)).note).toMatchObject({ visibility: "read", body: "Yes" });
    await db()
      .update(schema.clubs)
      .set({ cancelledAt: new Date() })
      .where(eq(schema.clubs.id, "read"));
    expect((await bookNotes(db(), "reader", book, { read: "read" })).talk).toBeNull();
    await db().update(schema.clubs).set({ cancelledAt: null }).where(eq(schema.clubs.id, "read"));
    await expect(bookNotes(db(), "reader", book, { read: "nope" })).rejects.toMatchObject({
      status: 404,
    });

    const mine = await myNotes(db(), "reader", {});
    expect(mine.notes.map((x) => x.body)).toEqual(["Yes", "On a classic", "Mine"]);
    expect(mine.notes[2]).toMatchObject({ chapterTitle: "Chapter 1", book: { id: "rel" } });
  });
});

describe("the note calls (web -> api -> core -> D1)", () => {
  const api = testApi();
  const call = (path: string, init: Parameters<typeof callApi>[2] = {}) => callApi(api, path, init);
  type Layers = Awaited<ReturnType<typeof bookNotes>>;
  const layers = async (user: string | undefined, book = "rel", read = "") =>
    json<Layers>(await call(`/books/${book}/notes${read ? `?read=${read}` : ""}`, { user }));

  it("save, change, pin, like and remove a shared note, each by the gate", async () => {
    const note = { id: "api-1", type: "note", bookId: "rel", body: "From the app" };
    const made = await call("/annotations", {
      method: "POST",
      user: "reader",
      body: { ...note, visibility: "read", readId: "read", locator: at(0, 0.4) },
    });
    expect(made.status).toBe(201);
    expect(await json(made)).toMatchObject({
      note: { id: "api-1", readId: "read", chapterId: ids[0] },
      keptPrivate: null,
    });
    // A chapter that is not open cannot be written to, and nobody outside the read may share with it.
    const closed = {
      ...note,
      id: "api-2",
      visibility: "read",
      readId: "read",
      locator: at(1, 0.1),
    };
    expect(
      (await call("/annotations", { method: "POST", user: "reader", body: closed })).status,
    ).toBe(403);
    const outside = {
      ...note,
      id: "api-3",
      visibility: "read",
      readId: "read",
      locator: at(0, 0.1),
    };
    expect(
      (await call("/annotations", { method: "POST", user: "stranger", body: outside })).status,
    ).toBe(404);
    expect((await call("/annotations", { method: "POST", body: note })).status).toBe(401);

    // Slow has not finished the chapter: the note is not theirs to see, so not theirs to like.
    const like = { targetType: "annotation", targetId: "api-1", kind: "like" };
    expect((await call("/reactions", { method: "PUT", user: "slow", body: like })).status).toBe(
      404,
    );
    await markChapter("slow", ids[0]);
    expect((await call("/reactions", { method: "PUT", user: "slow", body: like })).status).toBe(
      201,
    );
    expect((await layers("slow", "rel", "read")).group).toMatchObject([
      { id: "api-1", likeCount: 1, likedByMe: true },
    ]);

    // An answer needs the chapter's talk open to its writer.
    const answer = {
      id: "api-4",
      type: "comment",
      bookId: "rel",
      body: "I agree",
      parentId: "api-1",
    };
    expect(
      (await call("/annotations", { method: "POST", user: "slow", body: answer })).status,
    ).toBe(201);

    const pin = (user: string) =>
      call("/annotations/api-1/pin", { method: "PUT", user, body: { on: true } });
    expect((await pin("slow")).status).toBe(404);
    expect((await pin("co")).status).toBe(200);

    const edit = await call("/annotations/api-1", {
      method: "PATCH",
      user: "reader",
      body: { body: "Changed" },
    });
    expect(await json(edit)).toMatchObject({ note: { body: "Changed", isPinned: true } });
    expect(
      (await call("/annotations/api-1", { method: "PATCH", user: "slow", body: { body: "x" } }))
        .status,
    ).toBe(404);

    expect((await call("/annotations/api-1", { method: "DELETE", user: "slow" })).status).toBe(404);
    const down = await call("/annotations/api-1", {
      method: "DELETE",
      user: "writer",
      body: { reason: "Off topic" },
    });
    expect(down.status).toBe(200);
    expect((await layers("slow", "rel", "read")).group.map((x) => x.id)).toEqual([]);
  });

  it("never show another person's private note, hide a blocked person's, and give the signed out a classic's popular passages only", async () => {
    await save("slow", { locator: at(0, 0.5), body: "Private to slow" });
    await shared("slow", 0, 0.6, { body: "Shared by slow" });
    await shared("co", 0, 0.2, { body: "Guidance" });
    await markChapter("reader", ids[0]);
    const seen = async () => {
      const l = await layers("reader", "rel", "read");
      return [...l.leader, ...l.group].map((x) => x.body);
    };
    expect(await seen()).toEqual(["Guidance", "Shared by slow"]);
    await call("/blocks/slow", { method: "POST", user: "reader" });
    expect(await seen()).toEqual(["Guidance"]);

    for (const user of ["writer", "co", "reader"])
      await save(user, {
        bookId: "classic",
        type: "highlight",
        color: "yellow",
        visibility: "public",
        locator: { ...at(0, 0.1, "It was the best of times"), href: "x.xhtml" },
        body: undefined,
      });
    const anonymous = await layers(undefined, "classic");
    expect(anonymous.mine).toEqual([]);
    expect(anonymous.popular).toMatchObject([{ count: 3 }]);
    // A release is not the public's to read: its notes are not there to ask for.
    expect((await call("/books/rel/notes")).status).toBe(404);
    const mine = await json<{ notes: unknown[]; nextCursor: string | null }>(
      await call("/annotations?types=highlight", { user: "co" }),
    );
    expect(mine.notes).toHaveLength(1);
  });
});

describe("changing a note's color", () => {
  it("leaves words edited since the note was read", async () => {
    const { note } = await save("reader", { locator: at(0, 0.4), body: "first words" });
    const real = db();
    const edit = () =>
      db()
        .update(schema.annotations)
        .set({ body: "newer words" })
        .where(eq(schema.annotations.id, note.id));
    // The other edit lands after the color change has read the note and before it writes.
    const update = real.update.bind(real);
    type Write = { set: (v: object) => { where: (f: unknown) => { returning: () => unknown } } };
    const racing = Object.assign(Object.create(real) as typeof real, {
      update: (table: typeof schema.annotations) => ({
        set: (values: object) => ({
          where: (filter: unknown) => ({
            returning: async () => {
              await edit();
              return (update(table) as unknown as Write).set(values).where(filter).returning();
            },
          }),
        }),
      }),
    });
    const changed = await updateNote(racing, "reader", note.id, { color: "sage" });
    expect(changed!.note).toMatchObject({ color: "sage", body: "newer words" });
  });
});
