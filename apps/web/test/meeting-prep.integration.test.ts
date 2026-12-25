import type * as W from "@foxing/types";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { schema } from "@foxing/core";
import { api, post, seedChapters, seedClub } from "./reads-seed";
import { DAY, db, seedUser, wipe } from "./test-api";

type Made = { meeting: W.ReadMeeting };
let clubId = "";
let readId = "";

const meet = async (body: Partial<W.CreateMeetingInput> = {}, days = 3) =>
  (
    await post<Made>(`/reads/${clubId}/meetings`, "lead", {
      title: "Chapter night",
      meetingDate: Date.now() + days * DAY,
      ...body,
    })
  ).body.meeting.id;
const prep = async (id: string, user: string) =>
  (await api<W.MeetingPrep>(`/meetings/${id}/prep`, { user })).body;
const host = (id: string, user: string, userId?: string) =>
  post<Made>(`/meetings/${id}/host`, user, userId ? { userId } : undefined);
const CAME = { userId: "ann", attended: true };
const finish = (user: string, chapter: string) =>
  api(`/books/emma/chapters/${chapter}/finished`, { method: "PUT", user, body: {} });

/** A club of four reading Emma, three chapters, each at their own speed. */
beforeEach(async () => {
  await wipe();
  clubId = await seedClub("ann", "bob", "cy");
  await seedChapters("emma", 3, { title: "Emma", epubUrl: "x.epub" });
  const read = await post<{ read: W.ReadInfo }>(`/clubs/${clubId}/reads`, "lead", {
    bookId: "emma",
  });
  readId = read.body.read.id;
});

describe("the meeting page that prepares itself", () => {
  it("gathers what was shared on its chapters, each open only as far as the viewer has read", async () => {
    const id = await meet({
      discussesReadId: readId,
      fromChapterId: "emma-1",
      toChapterId: "emma-2",
    });
    expect((await finish("ann", "emma-1")).status).toBe(200);
    const note = await post("/annotations", "ann", {
      id: "n-1",
      bookId: "emma",
      chapterId: "emma-1",
      type: "note",
      body: "Mr Woodhouse and his gruel.",
      visibility: "read",
      readId,
    });
    expect(note.status).toBe(201);

    // Bob has read nothing: both chapters are listed, and what the others shared in them is held back.
    const bob = await prep(id, "bob");
    expect(bob).toMatchObject({
      place: { kind: "club", name: "Thursday readers" },
      read: { id: readId },
      ready: { finished: 0, of: 4, chapterTitle: bob.chapters[1].chapter.title },
    });
    expect(bob.chapters.map((c) => [c.chapter.chapterId, c.groupNotes, c.talk])).toEqual([
      ["emma-1", null, null],
      ["emma-2", null, null],
    ]);

    // "Show me anyway" on the first chapter opens that chapter alone. Nobody is kept out for not finishing.
    expect((await post(`/reads/${readId}/chapters/emma-1/reveal`, "bob")).status).toBe(200);
    const opened = await prep(id, "bob");
    expect(opened.chapters[0].groupNotes?.map((n) => [n.body, n.author?.username])).toEqual([
      ["Mr Woodhouse and his gruel.", "ann"],
    ]);
    expect(opened.chapters[0].talk).toEqual([]);
    expect(opened.chapters[1].groupNotes).toBeNull();

    // Ready counts the last chapter it discusses, by number and never by name.
    await finish("ann", "emma-2");
    await finish("lead", "emma-2");
    expect((await prep(id, "cy")).ready).toMatchObject({ finished: 2, of: 4 });

    // Only the people it is held for see it.
    await seedUser("dee");
    expect((await api(`/meetings/${id}/prep`, { user: "dee" })).status).toBe(404);
    expect((await api(`/meetings/${id}/prep`)).status).toBe(401);

    // A meeting that discusses no chapters has none to gather.
    expect(await prep(await meet(), "ann")).toMatchObject({
      read: null,
      chapters: [],
      ready: null,
    });
  });

  it("lets a member who takes the turn change that meeting and tick who came, and not call it off", async () => {
    const id = await meet({ repeat: "weekly" });
    expect((await host(id, "bob")).body.meeting).toMatchObject({
      canChange: true,
      canCallOff: false,
    });
    const change = (body: W.UpdateMeetingInput) =>
      api<Made>(`/meetings/${id}`, { method: "PATCH", user: "bob", body });
    const details = { locationName: "The Owl Cafe", description: "Bring the book." };
    expect((await change(details)).body.meeting).toMatchObject(details);
    expect((await change({ meetingDate: Date.now() + 4 * DAY })).status).toBe(200);
    // The later meetings are not his to change.
    expect((await change({ ...details, scope: "following" })).status).toBe(403);
    expect((await post(`/meetings/${id}/attended`, "bob", CAME)).status).toBe(200);
    expect((await post(`/meetings/${id}/cancel`, "bob")).status).toBe(403);

    // The member who made a meeting calls it off, whoever hosts it.
    const own = await post<Made>(`/reads/${clubId}/meetings`, "cy", {
      title: "Tea",
      meetingDate: Date.now() + DAY,
      hostId: "bob",
    });
    expect(own.body.meeting.canCallOff).toBe(true);
    expect((await post(`/meetings/${own.body.meeting.id}/cancel`, "bob")).status).toBe(403);
    expect((await post(`/meetings/${own.body.meeting.id}/cancel`, "cy")).status).toBe(200);
  });

  it("offers the turn to host to whoever has hosted least, and tells the member it is given to", async () => {
    const first = await meet({}, 3);
    // Nobody has hosted: the longest-standing member is first.
    expect((await prep(first, "ann")).nextHost).toMatchObject({ id: "lead", hosted: 0 });

    // A member takes an open turn; nobody takes one that is taken, but the people who may change the meeting give it on.
    expect((await host(first, "bob")).body.meeting.host).toMatchObject({ id: "bob" });
    expect((await prep(first, "ann")).nextHost).toBeNull();
    expect((await host(first, "cy")).status).toBe(403);
    expect((await host(first, "lead", "dee")).status).toBe(422);

    const second = await meet({}, 10);
    expect((await prep(second, "bob")).nextHost).toMatchObject({ id: "lead", hosted: 0 });
    expect((await host(second, "lead", "ann")).body.meeting.host).toMatchObject({ id: "ann" });
    const told = await db()
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, "ann"));
    expect(told.map((n) => n.title)).toContain("It is your turn to host");

    // Bob and Ann have had a turn: of the two who have not, the one longer in the club is next.
    const third = await meet({}, 17);
    expect((await prep(third, "cy")).nextHost).toMatchObject({ id: "lead", hosted: 0 });
    await host(third, "lead");
    const fourth = await meet({}, 24);
    expect((await prep(fourth, "cy")).nextHost).toMatchObject({ id: "cy", hosted: 0 });
    await host(fourth, "cy");
    // Everyone has hosted once: the turn goes back to whoever hosted longest ago.
    expect((await prep(await meet({}, 31), "cy")).nextHost).toMatchObject({ id: "bob", hosted: 1 });

    // A meeting already held offers no turn.
    await db()
      .update(schema.clubMeetings)
      .set({ hostId: null, meetingDate: new Date(Date.now() - DAY) })
      .where(eq(schema.clubMeetings.id, fourth));
    expect((await prep(fourth, "cy")).nextHost).toBeNull();
  });
});
