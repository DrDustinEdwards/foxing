import { bookClubsDomain, schema } from "@foxing/core";
import type * as W from "@foxing/types";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { api, post, seedChapters } from "./reads-seed";
import { db, seatOf, seedUser, wipe } from "./test-api";

type Club = { club: W.BookClubCard };
const patch = (id: string, user: string, body: object) =>
  api<Club>(`/clubs/${id}`, { method: "PATCH", user, body });
const asks = (id: string, user: string, code = "") =>
  api<W.JoinAsks>(`/reads/${id}/joining${code && `?code=${code}`}`, { user });

let id: string;

beforeEach(async () => {
  await wipe();
  for (const user of ["lead", "ann", "bob"]) await seedUser(user);
  await seedChapters("book", 2);
  const made = await post<Club>("/clubs", "lead", {
    name: "Thursday readers",
    rules: "Be kind.",
    welcome: "Glad you are here.",
    joinQuestions: ["What do you read?", "How did you find us?"],
  });
  id = made.body.club.id;
});

describe("joining a book club", () => {
  it("asks for the rules agreed to and each question answered, and keeps the answers for its leaders", async () => {
    expect((await asks(id, "ann")).body).toEqual({
      rules: "Be kind.",
      questions: ["What do you read?", "How did you find us?"],
      welcome: null,
    });
    const join = (body: object) => post(`/reads/${id}/join`, "ann", body);
    expect((await join({})).status).toBe(422);
    expect((await join({ agreeRules: true, answers: ["Novels"] })).status).toBe(422);
    expect((await join({ answers: ["Novels", "A friend"] })).status).toBe(422);
    expect((await join({ agreeRules: true, answers: ["kys", "A friend"] })).status).toBe(422);
    expect((await join({ agreeRules: true, answers: [" Novels ", "A friend"] })).status).toBe(201);
    const seat = await seatOf(id, "ann");
    expect(seat).toMatchObject({ status: "active", joinAnswers: ["Novels", "A friend"] });
    expect(seat?.rulesAgreedAt).toBeInstanceOf(Date);
    // With a seat the welcome comes; the leaders see what was set.
    expect((await asks(id, "ann")).body.welcome).toBe("Glad you are here.");
    const page = (await api<W.BookClubMemberPage>(`/clubs/${id}`, { user: "lead" })).body;
    expect(page.leading).toMatchObject({ rules: "Be kind.", welcome: "Glad you are here." });
    expect(
      (await api<W.BookClubMemberPage>(`/clubs/${id}`, { user: "ann" })).body.leading,
    ).toBeNull();

    // Coming back, the rules are not agreed to twice; the questions are asked again.
    await api(`/reads/${id}/seats/me`, { method: "DELETE", user: "ann" });
    expect((await join({ answers: ["Plays", "Still a friend"] })).status).toBe(201);
    expect((await seatOf(id, "ann"))?.joinAnswers).toEqual(["Plays", "Still a friend"]);
  });

  it("refuses answers and an agreement given to words that have since changed", async () => {
    const join = (shown: object) =>
      post<{ detail: string }>(`/reads/${id}/join`, "ann", {
        agreeRules: true,
        answers: ["Novels", "A friend"],
        rules: "Be kind.",
        questions: ["What do you read?", "How did you find us?"],
        ...shown,
      });
    await patch(id, "lead", { joinQuestions: ["Who sent you?", "How did you find us?"] });
    expect((await join({})).body.detail).toBe("The questions changed. Read them again.");
    await patch(id, "lead", { rules: "Be quiet." });
    expect((await join({})).body.detail).toBe("The rules changed. Read them again.");
    const now = { rules: "Be quiet.", questions: ["Who sent you?", "How did you find us?"] };
    expect((await join(now)).status).toBe(201);
  });

  it("shows what it asks only to a person who could join it", async () => {
    await patch(id, "lead", { visibility: "private" });
    expect((await asks(id, "bob")).status).toBe(404);
    const page = (await api<W.BookClubMemberPage>(`/clubs/${id}`, { user: "lead" })).body;
    expect((await asks(id, "bob", page.leading?.joinCode ?? "")).status).toBe(200);
    await api("/blocks/bob", { method: "POST", user: "lead" });
    expect((await asks(id, "bob", page.leading?.joinCode ?? "")).status).toBe(404);
  });

  it("is for adults when its leader says so, and so is each book it reads", async () => {
    // Only a leader who has said they are 18 or over may mark it.
    expect((await patch(id, "lead", { adultsOnly: true })).status).toBe(403);
    await post("/me/adult", "lead");
    const marked = await patch(id, "lead", { adultsOnly: true, rules: null, joinQuestions: [] });
    expect(marked.body).toMatchObject({ club: { adultsOnly: true } });
    expect((await post(`/reads/${id}/join`, "ann")).status).toBe(403);
    await post("/me/adult", "ann");
    expect((await post(`/reads/${id}/join`, "ann")).status).toBe(201);
    const read = await post<{ read: W.ReadInfo }>(`/clubs/${id}/reads`, "lead", { bookId: "book" });
    expect(read.body.read.adultsOnly).toBe(true);
  });

  it("is joined by invitation: by username, past approval, and never across a block", async () => {
    await patch(id, "lead", { rules: null, joinQuestions: [], memberApproval: true });
    const invite = (user: string, usernames: string[]) =>
      post<{ invited: string[]; skipped: string[] }>(`/reads/${id}/invites`, user, { usernames });
    expect((await invite("ann", ["bob"])).status).toBe(403);
    await api("/blocks/lead", { method: "POST", user: "bob" });
    const sent = await invite("lead", ["@Ann", "bob", "nobody", "lead"]);
    expect(sent.body).toEqual({ invited: ["ann"], skipped: ["bob", "nobody", "lead"] });
    expect(await seatOf(id, "ann")).toMatchObject({ status: "invited", invitedBy: "lead" });
    expect(await seatOf(id, "bob")).toBeUndefined();
    const told = await db()
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, "ann"));
    expect(told.map((n) => [n.type, n.title])).toEqual([
      ["seat_invited", "You are invited to Thursday readers"],
    ]);
    // Asked twice, a person is invited once; an invitation skips the leader's approval.
    expect((await invite("lead", ["ann"])).body.skipped).toEqual(["ann"]);
    expect((await post(`/reads/${id}/join`, "ann")).status).toBe(201);
    expect(await seatOf(id, "ann")).toMatchObject({ status: "active" });
  });

  it("lets its leader keep discussions, polls and meetings to the leaders", async () => {
    await patch(id, "lead", { rules: null, joinQuestions: [], memberCan: ["poll"] });
    await post(`/reads/${id}/join`, "ann");
    expect((await patch(id, "ann", { memberCan: [] })).status).toBe(403);
    const poll = {
      title: "Next?",
      options: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ],
    };
    expect((await post(`/reads/${id}/polls`, "ann", poll)).status).toBe(201);
    expect((await post(`/reads/${id}/threads`, "ann", { title: "Hello" })).status).toBe(403);
    expect(
      (await post(`/reads/${id}/meetings`, "ann", { title: "Tea", meetingDate: Date.now() + 9e7 }))
        .status,
    ).toBe(403);
    const thread = await post<{ thread: { id: string } }>(`/reads/${id}/threads`, "lead", {
      title: "Hello",
    });
    // A member still answers in a discussion a leader started.
    expect(
      (await post(`/threads/${thread.body.thread.id}/posts`, "ann", { content: "Hi" })).status,
    ).toBe(201);
    const card = (await api<W.BookClubPage>(`/clubs/${id}`, { user: "ann" })).body.club;
    expect(card.memberCan).toEqual(["poll"]);
    await db().update(schema.clubs).set({ memberCan: null }).where(eq(schema.clubs.id, id));
    expect((await post(`/reads/${id}/threads`, "ann", { title: "Hello" })).status).toBe(201);
  });
});

describe("leaving, closing and coming back", () => {
  beforeEach(async () => {
    await patch(id, "lead", { rules: null, joinQuestions: [] });
    await post(`/reads/${id}/join`, "ann");
  });

  it("leaves what a person wrote unless they take it down as they go", async () => {
    const thread = await post<{ thread: { id: string } }>(`/reads/${id}/threads`, "ann", {
      title: "Hello",
      body: "First.",
    });
    const posts = () => db().select().from(schema.clubPosts);
    await api(`/reads/${id}/seats/me`, { method: "DELETE", user: "ann" });
    expect((await posts()).map((p) => p.isRemoved)).toEqual([false]);
    await post(`/reads/${id}/join`, "ann");
    await post(`/threads/${thread.body.thread.id}/posts`, "lead", { content: "Welcome." });
    await api(`/reads/${id}/seats/me?keepWriting=0`, { method: "DELETE", user: "ann" });
    // Her post shows as taken down, by her; the leader's answer and the discussion stay.
    expect((await posts()).map((p) => [p.authorId, p.isRemoved, p.removedBy])).toEqual([
      ["ann", true, "ann"],
      ["lead", false, null],
    ]);
    expect((await db().select().from(schema.clubThreads))[0].isRemoved).toBe(false);
  });

  it("confirms a seat in what the club is reading only to a person it seats", async () => {
    const read = (
      await post<{ read: W.ReadInfo }>(`/clubs/${id}/reads`, "lead", { bookId: "book" })
    ).body.read.id;
    // The read's leader removed Bob before he joined the club.
    await db().insert(schema.clubMembers).values({ clubId: read, userId: "bob", status: "banned" });
    const join = (user: string) =>
      post(`/reads/${id}/join`, user, { agreeRules: true, answers: ["Novels", "A friend"] });
    expect((await join("ann")).status).toBe(201);
    expect((await join("bob")).status).toBe(201);
    expect((await seatOf(read, "bob"))?.status).toBe("banned");
    const told = (await db().select().from(schema.notifications)).filter(
      (n) => n.type === "seat_confirmed" && n.data?.readId === read,
    );
    expect(told.map((n) => n.userId)).toEqual(["ann"]);
  });

  it("closes out of sight, comes back as it was within 30 days, and is cleared after", async () => {
    const closed = () => api<{ clubs: W.ClosedClub[] }>("/clubs/closed", { user: "lead" });
    const mine = async (user: string) =>
      (await api<{ reads: W.MyReadCard[] }>("/reads/mine", { user })).body.reads;
    const read = (
      await post<{ read: W.ReadInfo }>(`/clubs/${id}/reads`, "lead", { bookId: "book" })
    ).body.read.id;
    await post(`/reads/${read}/finish`, "lead");
    expect((await post(`/clubs/${id}/want`, "ann", { bookId: "book" })).status).toBe(204);
    expect(await db().select().from(schema.readingLists)).toHaveLength(1);
    expect((await api(`/clubs/${id}`, { method: "DELETE", user: "lead" })).status).toBe(200);
    expect((await api(`/clubs/${id}`, { user: "ann" })).status).toBe(404);
    expect((await api(`/reads/${id}`, { user: "lead" })).status).toBe(404);
    expect((await api<{ clubs: unknown[] }>("/clubs/mine", { user: "ann" })).body.clubs).toEqual(
      [],
    );
    expect((await api<{ clubs: unknown[] }>("/clubs")).body.clubs).toEqual([]);
    // What the club read stays with the people who read it, on its own while the club is closed.
    expect(await mine("ann")).toMatchObject([{ id: read, club: null }]);
    expect((await closed()).body.clubs).toMatchObject([{ id, name: "Thursday readers" }]);
    expect((await closed()).body.clubs[0].restoreBy).toBeGreaterThan(Date.now() + 29 * 86_400_000);

    // Only its leader brings it back; its members are in it again.
    expect((await post(`/clubs/${id}/restore`, "ann")).status).toBe(404);
    expect((await post(`/clubs/${id}/restore`, "lead")).status).toBe(200);
    const page = (await api<W.BookClubPage>(`/clubs/${id}`, { user: "ann" })).body;
    expect(page).toMatchObject({
      view: "member",
      club: { memberCount: 2 },
      readBefore: [{ id: read }],
    });
    expect(await mine("ann")).toMatchObject([{ id: read, club: { id } }]);
    expect((await closed()).body.clubs).toEqual([]);

    // Closed 31 days ago: past bringing back, and the nightly job clears it.
    await api(`/clubs/${id}`, { method: "DELETE", user: "lead" });
    await db()
      .update(schema.clubs)
      .set({ deletedAt: new Date(Date.now() - 31 * 86_400_000) })
      .where(eq(schema.clubs.id, id));
    expect((await post(`/clubs/${id}/restore`, "lead")).status).toBe(404);
    expect(await bookClubsDomain.clearClosedClubs(db())).toBe(1);
    // Its want list goes with it, never left as the leader's own list.
    expect(await db().select().from(schema.readingLists)).toEqual([]);
    // Its read is left, on its own, with its seats.
    expect(await db().select().from(schema.clubs)).toMatchObject([{ id: read, clubId: null }]);
    expect(await mine("ann")).toMatchObject([{ id: read, club: null }]);
  });

  it("puts a person on the waiting list when every place is taken", async () => {
    await db().update(schema.clubs).set({ maxMembers: 2 }).where(eq(schema.clubs.id, id));
    const card = (await api<W.BookClubPage>(`/clubs/${id}`, { user: "bob" })).body.club;
    expect(card).toMatchObject({ canJoin: false, full: true });
    expect((await post(`/reads/${id}/join`, "bob")).status).toBe(201);
    expect(await seatOf(id, "bob")).toMatchObject({ status: "waitlisted" });
  });

  it("reopens a read its leader finished", async () => {
    const made = await post<{ read: W.ReadInfo }>(`/clubs/${id}/reads`, "lead", { bookId: "book" });
    const readId = made.body.read.id;
    await post(`/reads/${readId}/finish`, "lead");
    expect((await post(`/reads/${readId}/reopen`, "ann")).status).toBe(403);
    const again = await post<{ read: W.ReadInfo }>(`/reads/${readId}/reopen`, "lead");
    expect(again.body.read).toMatchObject({ state: "running", finishedAt: null });
    const page = (await api<W.BookClubMemberPage>(`/clubs/${id}`, { user: "ann" })).body;
    expect(page.club.reading.map((r) => r.id)).toEqual([readId]);
  });
});
