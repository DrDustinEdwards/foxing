import type * as W from "@foxing/types";
import { schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { api, post, seedChapters, setRead } from "./reads-seed";
import { seedUser, DAY, db, wipe } from "./test-api";

type Club = { club: W.BookClubCard };
const shelf = async (id: string, user: string) =>
  (await api<W.ClubShelf>(`/clubs/${id}/shelf`, { user })).body;
const want = (id: string, user: string, bookId: string, pitch?: string) =>
  post(`/clubs/${id}/want`, user, { bookId, pitch });

let id: string;

/** A club led by "lead" with "ann" in it, and three books in the catalog. */
beforeEach(async () => {
  await wipe();
  for (const user of ["lead", "ann", "bob"]) await seedUser(user);
  for (const book of ["emma", "ulysses", "dracula"])
    await seedChapters(book, 2, { title: book, epubUrl: "x.epub", coverUrl: "x.jpg" });
  const made = await post<Club>("/clubs", "lead", { name: "Thursday readers", goalBooks: 2 });
  id = made.body.club.id;
  const page = (await api<W.BookClubMemberPage>(`/clubs/${id}`, { user: "lead" })).body;
  await post(`/join/${page.leading?.joinCode}`, "ann");
});

describe("a book club's shelf", () => {
  it("keeps the books its members want to read, each with a pitch, and is no reader's own list", async () => {
    expect((await want(id, "bob", "emma")).status).toBe(404);
    expect((await want(id, "ann", "emma", "Short and funny.")).status).toBe(204);
    expect((await want(id, "lead", "ulysses")).status).toBe(204);
    expect((await want(id, "lead", "emma")).status).toBe(409);
    expect((await want(id, "ann", "dracula", "kys")).status).toBe(422);
    expect((await api(`/clubs/${id}/shelf`, { user: "bob" })).status).toBe(404);

    const ann = await shelf(id, "ann");
    expect(ann.want.map((w) => [w.book.id, w.pitch, w.addedBy?.username, w.canRemove])).toEqual([
      ["emma", "Short and funny.", "ann", true],
      ["ulysses", null, "lead", false],
    ]);
    // The list is kept in the leader's name and shows on none of the leader's own list pages.
    expect((await api<unknown[]>("/lists", { user: "lead" })).body).toEqual([]);
    const [row] = await db().select().from(schema.readingLists);
    expect((await api(`/lists/${row.id}`, { user: "lead" })).status).toBe(404);

    // A member takes off only what they added; a leader anything.
    const off = (user: string, bookId: string) =>
      api(`/clubs/${id}/want/${bookId}`, { method: "DELETE", user });
    expect((await off("ann", "ulysses")).status).toBe(403);
    expect((await off("lead", "emma")).status).toBe(204);
    expect((await shelf(id, "ann")).want.map((w) => w.book.id)).toEqual(["ulysses"]);
  });

  it("counts finished books toward the goal, ranks them by shared ratings, and lists what is ahead", async () => {
    expect((await shelf(id, "ann")).goal).toMatchObject({ books: 2, finished: 0 });
    const read = await post<{ read: W.ReadInfo }>(`/clubs/${id}/reads`, "lead", { bookId: "emma" });
    const readId = read.body.read.id;
    const made = await post(`/reads/${readId}/threads`, "ann", { title: "Well", body: "Good." });
    expect(made.status).toBe(201);
    await api(`/reads/${readId}/rating`, {
      method: "PUT",
      user: "ann",
      body: { ratingHalf: 9, share: true },
    });
    await api(`/reads/${readId}/rating`, {
      method: "PUT",
      user: "lead",
      body: { ratingHalf: 6, share: false },
    });
    await setRead(readId, { finishedAt: new Date() });
    // A second book with dated chapters still ahead, and a meeting next week.
    const next = await post<{ read: W.ReadInfo }>(`/clubs/${id}/reads`, "lead", {
      bookId: "dracula",
    });
    const at = Date.now() + 3 * DAY;
    await db()
      .update(schema.readChapters)
      .set({ opensAt: new Date(at) })
      .where(eq(schema.readChapters.clubId, next.body.read.id));
    await setRead(next.body.read.id, { selfPaced: false });
    await post(`/reads/${id}/meetings`, "lead", {
      title: "Tea",
      meetingDate: Date.now() + 7 * DAY,
    });

    // Only meetings already held are counted in the record.
    await db()
      .insert(schema.clubMeetings)
      .values({
        clubId: id,
        createdBy: "lead",
        title: "Last week",
        meetingDate: new Date(Date.now() - 7 * DAY),
      });
    const seen = await shelf(id, "ann");
    expect(seen.goal).toMatchObject({ books: 2, finished: 1 });
    expect(seen.record).toMatchObject({ comments: 1, meetings: 1 });
    expect(seen.record.books.map((b) => [b.book.id, b.averageHalf, b.ratings])).toEqual([
      ["emma", 9, 1],
    ]);
    expect(seen.record.best.map((b) => b.book.id)).toEqual(["emma"]);
    expect(seen.comingUp.map((e) => [e.kind, e.title])).toEqual([
      ["start", "dracula"],
      ["meeting", "Tea"],
    ]);

    // Only the leader changes the goal; null takes it away.
    expect(
      (await api(`/clubs/${id}`, { method: "PATCH", user: "ann", body: { goalBooks: 9 } })).status,
    ).toBe(403);
    await api(`/clubs/${id}`, { method: "PATCH", user: "lead", body: { goalBooks: null } });
    expect((await shelf(id, "ann")).goal).toBeNull();
  });

  it("suggests books that fit what its sharing members read, never one it has read or already wants", async () => {
    await db()
      .update(schema.books)
      .set({ subjects: ["Gothic"], avgRating: 4.5 } as never);
    await db()
      .insert(schema.userBooks)
      .values({ userId: "ann", bookId: "dracula", status: "finished" });
    await want(id, "lead", "ulysses");
    const seen = await shelf(id, "lead");
    expect(seen.suggestions.map((s) => s.book.id)).toEqual(["emma"]);
    expect(seen.suggestions[0].reason).toBeTruthy();
    // A member who keeps their reading to themselves lends nothing to the suggestions.
    for (const user of ["ann", "lead"])
      await db()
        .update(schema.profiles)
        .set({ visibility: { progress: "private" } })
        .where(eq(schema.profiles.id, user));
    expect((await shelf(id, "lead")).suggestions).toEqual([]);
  });
});
