import type * as W from "@foxing/types";
import { schema } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { api, db, post, seatOf, seedChapters, wipe } from "./reads-seed";
import { seedUser } from "./test-api";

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
