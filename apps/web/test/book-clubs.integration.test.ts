import type * as W from "@foxing/types";
import { schema, views } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { api, post, seedChapters } from "./reads-seed";
import { seedUser, db, seatOf, wipe } from "./test-api";

type Club = { club: W.BookClubCard };
type Read = { read: W.ReadInfo };
const status = async (rowId: string, userId: string) => (await seatOf(rowId, userId))?.status;
const clubPage = (id: string, user?: string, code?: string) =>
  api<W.BookClubPage>(`/clubs/${id}${code ? `?code=${code}` : ""}`, { user });
const leave = (rowId: string, user: string) =>
  api(`/reads/${rowId}/seats/me`, { method: "DELETE", user });

/** A club led by "lead" with "ann" in it. */
async function club(input: Partial<W.CreateBookClubInput> = {}) {
  const made = await post<Club>("/clubs", "lead", { name: "Thursday readers", ...input });
  const id = made.body.club.id;
  const code = (await clubPage(id, "lead")).body as W.BookClubMemberPage;
  await post(`/join/${code.leading?.joinCode}`, "ann");
  return id;
}

const pick = (clubId: string, user: string, body: object = {}) =>
  post<Read>(`/clubs/${clubId}/reads`, user, { bookId: "book", ...body });

beforeEach(async () => {
  await wipe();
  for (const id of ["lead", "ann", "bob", "cy"]) await seedUser(id);
  await seedChapters("book", 3);
});

describe("a book club", () => {
  it("is made published, listed under clubs and never under reads", async () => {
    const made = await post<Club>("/clubs", "lead", { name: "Thursday readers", about: "Slowly." });
    expect(made.status).toBe(201);
    expect(made.body.club).toMatchObject({ name: "Thursday readers", memberCount: 1, reading: [] });
    const id = made.body.club.id;

    // A club of one is not listed yet: its own address and its invitation are the ways in.
    expect((await api<{ clubs: W.BookClubCard[] }>("/clubs")).body.clubs).toEqual([]);
    expect((await post(`/reads/${id}/join`, "ann")).status).toBe(201);
    expect((await api<{ clubs: W.BookClubCard[] }>("/clubs")).body.clubs.map((c) => c.id)).toEqual([
      id,
    ]);
    expect((await api<W.ReadsPage>("/reads")).body.reads).toEqual([]);
    expect(
      (await api<{ reads: W.MyReadCard[] }>("/reads/mine", { user: "lead" })).body.reads,
    ).toEqual([]);
    // The web sends its old read address on to the club's page, and tells nobody of a link-only club they are not in.
    expect(await views.pageKind(db(), id, "bob")).toMatchObject({ kind: "club" });
    const hidden = await post<Club>("/clubs", "lead", { name: "Quiet", visibility: "private" });
    expect(await views.pageKind(db(), hidden.body.club.id, "bob")).toBeNull();
    expect(await views.pageKind(db(), hidden.body.club.id, "lead")).toMatchObject({ kind: "club" });
    await db().delete(schema.clubs).where(eq(schema.clubs.id, hidden.body.club.id));
    // A club is not a read: the read's page does not answer for it.
    expect((await api(`/reads/${id}`, { user: "lead" })).status).toBe(404);
    const mine = await api<{ clubs: W.MyBookClubCard[] }>("/clubs/mine", { user: "lead" });
    expect(mine.body.clubs[0]).toMatchObject({ id, seat: { role: "owner", status: "active" } });
  });

  it("is not there for a person blocked by, or blocking, anyone who leads it", async () => {
    const id = await club();
    await api("/blocks/bob", { method: "POST", user: "lead" });
    expect((await post(`/reads/${id}/join`, "bob")).status).toBe(404);
    await api("/blocks/lead", { method: "POST", user: "cy" });
    expect((await post(`/reads/${id}/join`, "cy")).status).toBe(404);
    expect(await status(id, "bob")).toBeUndefined();
  });

  it("shows a visitor its name and what it reads, and a member its people and talk", async () => {
    const id = await club();
    const outside = (await clubPage(id, "bob")).body;
    expect(outside).toMatchObject({ view: "public", seat: null, club: { memberCount: 2 } });
    expect(outside).not.toHaveProperty("threads");

    await post(`/reads/${id}/threads`, "ann", { title: "What next?", body: "Ideas here." });
    const inside = (await clubPage(id, "ann")).body as W.BookClubMemberPage;
    expect(inside.view).toBe("member");
    expect(inside.leading).toBeNull();
    expect(inside.threads.map((t) => t.title)).toEqual(["What next?"]);
    expect(inside.people.people.map((p) => p.userId).sort()).toEqual(["ann", "lead"]);
    expect(((await clubPage(id, "lead")).body as W.BookClubMemberPage).leading?.drafts).toEqual([]);
  });

  it("lets any member start a poll or a meeting and end their own, which a read keeps for its leaders", async () => {
    const id = await club();
    const poll = await post<{ poll: W.ReadPoll }>(`/reads/${id}/polls`, "ann", {
      title: "Next book?",
      pollType: "single",
      options: [
        { id: "a", label: "Emma" },
        { id: "b", label: "Persuasion" },
      ],
    });
    expect(poll.status).toBe(201);
    const meeting = await post(`/reads/${id}/meetings`, "ann", {
      title: "Tea",
      meetingDate: Date.now() + 86_400_000,
    });
    expect(meeting.status).toBe(201);
    await post(`/reads/${id}/join`, "bob");
    expect((await post(`/polls/${poll.body.poll.id}/close`, "bob")).status).toBe(403);
    expect((await post(`/polls/${poll.body.poll.id}/close`, "ann")).status).toBe(200);

    const read = (await pick(id, "lead")).body.read;
    const inRead = await post(`/reads/${read.id}/polls`, "ann", {
      title: "No",
      pollType: "single",
      options: [
        { id: "a", label: "x" },
        { id: "b", label: "y" },
      ],
    });
    expect(inRead.status).toBe(403);
  });

  it("finds the club's threads by a word in a title or a post", async () => {
    const id = await club();
    await post(`/reads/${id}/threads`, "ann", { title: "Austen next?", body: "Or the Brontes." });
    await post(`/reads/${id}/threads`, "lead", { title: "Snacks", body: "Bring 100% of them." });
    const find = async (q: string) =>
      (
        await api<W.ReadThreadsPage>(`/reads/${id}/threads?q=${encodeURIComponent(q)}`, {
          user: "ann",
        })
      ).body.threads.map((t) => t.title);
    expect(await find("austen")).toEqual(["Austen next?"]);
    expect(await find("brontes")).toEqual(["Austen next?"]);
    expect(await find("100%")).toEqual(["Snacks"]);
    expect(await find("%")).toEqual(["Snacks"]);
    expect(await find("dickens")).toEqual([]);
  });

  it("keeps a link-only club from anyone without its code", async () => {
    const id = await club({ visibility: "private" });
    expect((await clubPage(id, "bob")).status).toBe(404);
    expect((await api<{ clubs: W.BookClubCard[] }>("/clubs")).body.clubs).toEqual([]);
    const code = ((await clubPage(id, "lead")).body as W.BookClubMemberPage).leading?.joinCode;
    expect((await clubPage(id, "bob", code ?? "")).body.view).toBe("public");
  });

  it("answers not found for a row that is a read", async () => {
    const made = await post<Read>("/reads", "lead", { title: "A draft", timezone: "UTC" });
    expect((await clubPage(made.body.read.id, "lead")).status).toBe(404);
    const id = await club();
    const read = (await pick(id, "lead")).body.read;
    expect((await clubPage(read.id, "lead")).status).toBe(404);
  });
});

describe("pick our next book", () => {
  it("starts a free, self-paced read in the club, published, with a seat for every member", async () => {
    const id = await club();
    // The seats and the mark for adults are the club's: neither can be set on one read.
    expect((await pick(id, "lead", { seatLimit: 2 })).status).toBe(422);
    expect((await pick(id, "lead", { adultsOnly: true })).status).toBe(422);
    const picked = await pick(id, "lead");
    expect(picked.status).toBe(201);
    const read = picked.body.read;
    expect(read).toMatchObject({
      title: "Book book",
      selfPaced: true,
      price: null,
      state: "running",
      seatsTaken: 2,
      club: { id, name: "Thursday readers" },
    });
    expect(await status(read.id, "ann")).toBe("active");

    const page = (await api<W.ReadPage>(`/reads/${read.id}`, { user: "ann" }))
      .body as W.ReadSeatPage;
    expect(page.view).toBe("seat");
    expect(page.chapters.map((c) => c.isOpen)).toEqual([true, true, true]);
    const told = await db()
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, "ann"));
    expect(told.map((n) => n.type)).toContain("seat_confirmed");

    const card = (await clubPage(id, "ann")).body.club;
    expect(card.reading.map((r) => r.id)).toEqual([read.id]);
    expect((await api<W.ReadsPage>("/reads")).body.reads).toEqual([]);
    const mine = await api<{ reads: W.MyReadCard[] }>("/reads/mine", { user: "ann" });
    expect(mine.body.reads.map((r) => r.id)).toEqual([read.id]);
  });

  it("is the club's leaders' alone", async () => {
    const id = await club();
    expect((await pick(id, "ann")).status).toBe(403);
    expect((await pick(id, "bob")).status).toBe(403);
  });

  it("leaves a dated read as a draft its leader schedules, with the members already seated", async () => {
    const id = await club();
    const read = (await pick(id, "lead", { selfPaced: false, title: "Emma in May" })).body.read;
    expect(read).toMatchObject({ state: "draft", title: "Emma in May" });
    expect(await status(read.id, "ann")).toBe("active");
    expect((await api(`/reads/${read.id}`, { user: "ann" })).status).toBe(404); // a draft is its leader's alone
    const leading = ((await clubPage(id, "lead")).body as W.BookClubMemberPage).leading;
    expect(leading?.drafts.map((r) => r.id)).toEqual([read.id]);
    expect((await clubPage(id, "ann")).body.club.reading).toEqual([]);
  });

  it("moves a finished read to what the club read before", async () => {
    const id = await club();
    const read = (await pick(id, "lead")).body.read;
    await post(`/reads/${read.id}/finish`, "lead");
    const page = (await clubPage(id, "ann")).body as W.BookClubMemberPage;
    expect(page.club.reading).toEqual([]);
    expect(page.readBefore.map((r) => r.id)).toEqual([read.id]);
  });
});

describe("a place in the club and a seat in its read", () => {
  it("seats a person who joins the club later in what it is reading", async () => {
    const id = await club();
    const read = (await pick(id, "lead")).body.read;
    expect((await post(`/reads/${id}/join`, "bob")).status).toBe(201);
    expect(await status(read.id, "bob")).toBe("active");
  });

  it("seats a person the leader lets in", async () => {
    const id = await club({ memberApproval: true });
    const read = (await pick(id, "lead")).body.read;
    await post(`/reads/${id}/join`, "bob");
    expect(await status(id, "bob")).toBe("requested");
    expect(await status(read.id, "bob")).toBeUndefined();
    await post(`/reads/${id}/seats/bob/approve`, "lead");
    expect(await status(read.id, "bob")).toBe("active");
    // The notice says it is a club's, so a tap opens the club's page.
    const [told] = await db()
      .select({ data: schema.notifications.data })
      .from(schema.notifications)
      .where(eq(schema.notifications.type, "club_approval"));
    expect(told.data).toEqual({ clubId: id, isClub: true });
  });

  it("lets nobody outside the club join its read, and a member who left the read come back", async () => {
    const id = await club();
    const read = (await pick(id, "lead")).body.read;
    expect((await post(`/reads/${read.id}/join`, "bob")).status).toBe(403);

    expect((await leave(read.id, "ann")).status).toBe(200);
    expect(await status(id, "ann")).toBe("active"); // still in the club
    expect((await post(`/reads/${read.id}/join`, "ann")).status).toBe(201);
    expect(await status(read.id, "ann")).toBe("active");
  });

  it("takes the seat away when the member leaves the club or is removed from it", async () => {
    const id = await club();
    await post(`/reads/${id}/join`, "bob");
    const read = (await pick(id, "lead")).body.read;

    await leave(id, "ann");
    expect(await status(read.id, "ann")).toBe("left");
    await post(`/reads/${id}/seats/bob/ban`, "lead");
    expect(await status(read.id, "bob")).toBe("banned");
    expect((await api(`/reads/${read.id}`, { user: "bob" })).body).toMatchObject({
      view: "public",
    });
  });

  it("keeps a member who leads one of the club's reads until they hand it over", async () => {
    const id = await club();
    const read = (await pick(id, "lead")).body.read;
    await post(`/reads/${read.id}/hand-over`, "lead", { userId: "ann" });
    expect((await leave(id, "ann")).status).toBe(409);
    expect((await post(`/reads/${id}/seats/ann/ban`, "lead")).status).toBe(409);
    expect(await status(id, "ann")).toBe("active");
  });
});

describe("closing a club", () => {
  it("waits until the club is between books, and leaves what it read standing", async () => {
    const id = await club();
    const read = (await pick(id, "lead")).body.read;
    expect((await api(`/clubs/${id}`, { method: "DELETE", user: "ann" })).status).toBe(403);
    expect((await api(`/clubs/${id}`, { method: "DELETE", user: "lead" })).status).toBe(409);
    await post(`/reads/${read.id}/finish`, "lead");
    expect((await api(`/clubs/${id}`, { method: "DELETE", user: "lead" })).status).toBe(200);
    expect((await clubPage(id, "lead")).status).toBe(404);
    const kept = (await api<W.ReadPage>(`/reads/${read.id}`, { user: "ann" }))
      .body as W.ReadSeatPage;
    expect(kept.read).toMatchObject({ id: read.id, club: null });
  });

  it("renames under a read's rule: the leader anything, a member nothing", async () => {
    const id = await club();
    const renamed = await api<Club>(`/clubs/${id}`, {
      method: "PATCH",
      user: "lead",
      body: { name: "Friday readers", about: null },
    });
    expect(renamed.body.club).toMatchObject({ name: "Friday readers", about: null });
    const refused = await api(`/clubs/${id}`, {
      method: "PATCH",
      user: "ann",
      body: { name: "Mine" },
    });
    expect(refused.status).toBe(403);
  });
});
