import type * as W from "@foxing/types";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { api, post, seedChapters, seedClub, setRead } from "./reads-seed";
import { clubMeetingsDomain, deleteAccount, schema } from "@foxing/core";
import { noMoney, seedUser, DAY, db, wipe } from "./test-api";

type Made = { meeting: W.ReadMeeting };
let clubId = "";
const soon = Date.now() + 3 * DAY;
const meet = (body: Partial<W.CreateMeetingInput> = {}, user = "lead") =>
  post<Made>(`/reads/${clubId}/meetings`, user, {
    title: "Chapter night",
    meetingDate: soon,
    ...body,
  });
const change = (id: string, user: string, body: W.UpdateMeetingInput) =>
  api<Made>(`/meetings/${id}`, { method: "PATCH", user, body });
const answer = (id: string, user: string, status: W.RsvpAnswer, bringing?: string) =>
  post<{ status: W.RsvpStatus }>(`/meetings/${id}/rsvp`, user, { status, bringing });
const page = async (user = "lead") =>
  (await api<W.BookClubMemberPage>(`/clubs/${clubId}`, { user })).body;
const shown = async (id: string, user = "lead") =>
  (await page(user)).meetings.find((m) => m.id === id) as W.ReadMeeting;
const told = async (user: string) =>
  (await db().select().from(schema.notifications).where(eq(schema.notifications.userId, user)))
    .filter((n) => n.type === "meeting_reminder")
    .map((n) => n.title);

beforeEach(async () => {
  await wipe();
  clubId = await seedClub("ann", "bob", "cy");
});

describe("the meeting page", () => {
  it("shows the place, the link, the host and who is coming with what they bring", async () => {
    const { body, status } = await meet({
      meetingType: "hybrid",
      locationName: "The Owl Cafe",
      locationAddress: "12 High Street",
      locationUrl: "https://meet.example/owl",
      endDate: soon + 3_600_000,
      hostId: "ann",
    });
    expect(status).toBe(201);
    const id = body.meeting.id;
    expect((await answer(id, "bob", "going", "the wine")).body.status).toBe("going");
    await answer(id, "cy", "maybe");

    const m = await shown(id, "cy");
    expect(m).toMatchObject({
      locationName: "The Owl Cafe",
      locationAddress: "12 High Street",
      locationUrl: "https://meet.example/owl",
      host: { id: "ann" },
      rsvps: { going: 1, maybe: 1 },
      myRsvp: "maybe",
      canChange: false,
    });
    expect(m.going).toEqual([{ id: "bob", name: expect.any(String), bringing: "the wine" }]);
    // Someone a member blocked is counted and not named; the people leading still see who comes.
    for (const user of ["ann", "lead"]) await api("/blocks/bob", { method: "POST", user });
    expect(await shown(id, "ann")).toMatchObject({ rsvps: { going: 1 }, going: [] });
    expect((await shown(id, "lead")).going).toHaveLength(1);
    for (const user of ["ann", "lead"]) await api("/blocks/bob", { method: "DELETE", user });
    // The host changes the meeting; another member does not.
    expect((await shown(id, "ann")).canChange).toBe(true);
    expect((await change(id, "cy", { title: "Mine now" })).status).toBe(403);
    expect((await meet({ hostId: "stranger" })).status).toBe(422);
    expect((await meet({ endDate: soon - 1 })).status).toBe(422);
  });

  it("tells people when a meeting moves or is called off, and raises its revision", async () => {
    const id = (await meet()).body.meeting.id;
    await answer(id, "bob", "not_going");
    // A new title alone tells nobody.
    expect(
      (await change(id, "lead", { title: "Chapter night, again" })).body.meeting.revision,
    ).toBe(1);
    expect(await told("ann")).toEqual(["New meeting in Thursday readers"]);

    const moved = await change(id, "lead", { meetingDate: soon + DAY });
    expect(moved.body.meeting).toMatchObject({ revision: 2, meetingDate: soon + DAY });
    expect(await told("ann")).toContain("A meeting moved");
    // Someone who said they are not coming is left alone.
    expect(await told("bob")).not.toContain("A meeting moved");

    expect((await post<Made>(`/meetings/${id}/cancel`, "lead")).body.meeting.isCancelled).toBe(
      true,
    );
    expect(await told("ann")).toContain("A meeting was called off");
    expect((await answer(id, "ann", "going")).status).toBe(409);
    expect((await change(id, "lead", { title: "Back on" })).status).toBe(409);
  });

  it("moves by whole weeks at the same time of day where the club is, across a clock change", async () => {
    await db()
      .update(schema.clubs)
      .set({ timezone: "America/Chicago" })
      .where(eq(schema.clubs.id, clubId));
    // 7 pm in Chicago, a week before its clocks go forward on 13 March 2033.
    const evening = Date.UTC(2033, 2, 8, 1);
    const { id } = (await meet({ meetingDate: evening, endDate: evening + 3_600_000 })).body
      .meeting;
    const { meeting } = (await change(id, "lead", { weeksLater: 1 })).body;
    expect(meeting.meetingDate).toBe(Date.UTC(2033, 2, 15, 0));
    expect(meeting.endDate).toBe(Date.UTC(2033, 2, 15, 1));
  });

  it("keeps a limit: the next person waits, and takes the place that opens", async () => {
    const id = (await meet({ rsvpLimit: 1 })).body.meeting.id;
    expect((await answer(id, "ann", "going")).body.status).toBe("going");
    expect((await answer(id, "bob", "going")).body.status).toBe("waitlisted");
    expect((await answer(id, "cy", "going")).body.status).toBe("waitlisted");
    // Asking again does not lose bob's place in the line.
    expect((await answer(id, "bob", "going")).body.status).toBe("waitlisted");
    const full = await shown(id, "bob");
    expect(full).toMatchObject({ rsvps: { going: 1, waitlisted: 2 }, myRsvp: "waitlisted" });
    expect(full.waiting.map((p) => p.id)).toEqual(["bob", "cy"]);

    // A smaller limit takes no one's place, and saving the answer again keeps it.
    const two = (await meet({ rsvpLimit: 2 })).body.meeting.id;
    for (const who of ["ann", "bob"]) await answer(two, who, "going");
    await change(two, "lead", { rsvpLimit: 1 });
    expect((await answer(two, "ann", "going")).body.status).toBe("going");

    await answer(id, "ann", "not_going");
    expect((await shown(id, "bob")).myRsvp).toBe("going");
    expect((await shown(id, "cy")).myRsvp).toBe("waitlisted");
    expect(await told("bob")).toContain("A place opened: you are going");
    // A bigger limit seats the rest.
    await change(id, "lead", { rsvpLimit: 2 });
    expect((await shown(id, "cy")).myRsvp).toBe("going");
  });

  it("gives up the place of someone who left the club, and the line moves", async () => {
    const id = (await meet({ rsvpLimit: 1 })).body.meeting.id;
    for (const who of ["ann", "bob", "cy"]) await answer(id, who, "going");
    await clubMeetingsDomain.freeMeetingPlaces(db());
    expect((await shown(id, "ann")).myRsvp).toBe("going");
    expect((await api(`/reads/${clubId}/seats/me`, { method: "DELETE", user: "ann" })).status).toBe(
      200,
    );
    await clubMeetingsDomain.freeMeetingPlaces(db());
    expect(await shown(id, "bob")).toMatchObject({
      rsvps: { going: 1, waitlisted: 1 },
      myRsvp: "going",
    });
    expect(await told("bob")).toContain("A place opened: you are going");
    expect((await shown(id, "cy")).myRsvp).toBe("waitlisted");
  });

  it("repeats: the meeting and the next three, changed or called off one at a time or from one on", async () => {
    const first = (await meet({ repeat: "weekly", endDate: soon + 3_600_000 })).body.meeting;
    expect(first.repeat).toBe("weekly");
    const all = (await page()).meetings;
    expect(all.map((m) => m.meetingDate - soon)).toEqual([0, 7 * DAY, 14 * DAY, 21 * DAY]);
    expect(all.every((m) => m.endDate === m.meetingDate + 3_600_000)).toBe(true);
    // One notice for the lot.
    expect(await told("ann")).toHaveLength(1);

    await change(all[1].id, "lead", {
      meetingDate: all[1].meetingDate + DAY,
      locationName: "Upstairs",
      scope: "following",
    });
    const after = (await page()).meetings;
    expect(after.map((m) => m.meetingDate - soon)).toEqual([0, 8 * DAY, 15 * DAY, 22 * DAY]);
    expect(after.map((m) => m.locationName)).toEqual([null, "Upstairs", "Upstairs", "Upstairs"]);

    await change(after[3].id, "lead", { title: "The last one" });
    expect(
      (await page()).meetings.map((m) => m.title).filter((t) => t === "The last one"),
    ).toHaveLength(1);

    // Raising the limit from one meeting on gives each of them its waiting person a place.
    const [, two, three] = after;
    await change(two.id, "lead", { rsvpLimit: 1, scope: "following" });
    for (const m of [two, three]) {
      await answer(m.id, "ann", "going");
      expect((await answer(m.id, "bob", "going")).body.status).toBe("waitlisted");
    }
    await change(two.id, "lead", { rsvpLimit: 2, scope: "following" });
    for (const m of [two, three]) expect((await shown(m.id, "bob")).myRsvp).toBe("going");

    await post(`/meetings/${after[2].id}/cancel`, "lead", { scope: "following" });
    expect((await page()).meetings.map((m) => m.isCancelled)).toEqual([false, false, true, true]);
  });

  it("repeats at the same time of day for whoever set it, across a clock change and a short month", async () => {
    await db()
      .update(schema.profiles)
      .set({ timezone: "America/Chicago" })
      .where(eq(schema.profiles.id, "lead"));
    // 7 pm in Chicago, whose clocks go forward on 13 March 2033.
    for (const [repeat, first, ...next] of [
      ["weekly", "2033-03-08T01", "2033-03-15T00", "2033-03-22T00", "2033-03-29T00"],
      ["biweekly", "2033-03-08T01", "2033-03-22T00", "2033-04-05T00", "2033-04-19T00"],
      // The 31st of January, then the last evening of each shorter month.
      ["monthly", "2033-02-01T01", "2033-03-01T01", "2033-04-01T00", "2033-05-01T00"],
    ] as const) {
      const { meeting } = (await meet({ repeat, meetingDate: Date.parse(`${first}:00Z`) })).body;
      const rows = await db().select().from(schema.clubMeetings);
      const { seriesId } = rows.find((m) => m.id === meeting.id)!;
      const series = rows.filter((m) => m.seriesId === seriesId);
      expect(series.map((m) => m.meetingDate.toISOString().slice(0, 13)).sort()).toEqual([
        first,
        ...next,
      ]);
    }
  });

  it("says which chapters a meeting discusses, from a read of the club only", async () => {
    await seedChapters("book", 3);
    await seedChapters("other", 2);
    const read = await post<{ read: W.ReadCard }>(`/clubs/${clubId}/reads`, "lead", {
      bookId: "book",
    });
    expect(read.status).toBe(201);
    const { reads } = (
      await api<{ reads: W.MeetingRead[] }>(`/reads/${clubId}/meeting-reads`, { user: "ann" })
    ).body;
    expect(reads).toHaveLength(1);
    const [one, two] = reads[0].chapters;

    const made = await meet({
      discussesReadId: reads[0].id,
      fromChapterId: one.id,
      toChapterId: two.id,
    });
    expect(made.body.meeting.discusses).toMatchObject({
      from: one.title,
      to: two.title,
      bookId: "book",
      // Whoever leads that read may have its questions drafted; a member may not.
      canDraft: true,
    });
    expect((await shown(made.body.meeting.id, "ann")).discusses?.canDraft).toBe(false);
    // Backwards, or a chapter of another book: refused.
    expect(
      (await meet({ discussesReadId: reads[0].id, fromChapterId: two.id, toChapterId: one.id }))
        .status,
    ).toBe(422);
    const [stray] = await db()
      .select()
      .from(schema.bookChapters)
      .where(eq(schema.bookChapters.bookId, "other"));
    expect((await meet({ discussesReadId: reads[0].id, fromChapterId: stray.id })).status).toBe(
      422,
    );
    expect((await meet({ discussesReadId: "nope", fromChapterId: one.id })).status).toBe(422);

    // Neither a draft nor a read that was called off is offered.
    for (const off of [
      { publishedAt: null },
      { publishedAt: new Date(), cancelledAt: new Date() },
    ]) {
      await setRead(reads[0].id, off);
      const left = await api<{ reads: W.MeetingRead[] }>(`/reads/${clubId}/meeting-reads`, {
        user: "ann",
      });
      expect(left.body.reads).toEqual([]);
      // Nor taken when a request names it anyway.
      expect((await meet({ discussesReadId: reads[0].id, fromChapterId: one.id })).status).toBe(
        422,
      );
    }
  });

  it("records a meeting that already happened, quietly, and who came", async () => {
    const was = await meet({ meetingDate: Date.now() - DAY, title: "Last month" });
    expect(was.status).toBe(201);
    expect(await told("ann")).toEqual([]);
    // Only the people leading enter the past.
    expect((await meet({ meetingDate: Date.now() - DAY }, "ann")).status).toBe(403);
    // Nor does a member make one for tomorrow and move it there.
    const hers = (await meet({ meetingDate: Date.now() + DAY }, "ann")).body.meeting.id;
    expect((await change(hers, "ann", { meetingDate: Date.now() - DAY })).status).toBe(403);
    expect((await change(hers, "ann", { meetingDate: Date.now() + 2 * DAY })).status).toBe(200);
    const id = was.body.meeting.id;
    expect((await answer(id, "ann", "going")).status).toBe(409);

    expect(
      (await post(`/meetings/${id}/attended`, "ann", { userId: "ann", attended: true })).status,
    ).toBe(403);
    await post(`/meetings/${id}/attended`, "lead", { userId: "ann", attended: true });
    const [row] = await db()
      .select()
      .from(schema.clubMeetingRsvps)
      .where(eq(schema.clubMeetingRsvps.meetingId, id));
    expect(row).toMatchObject({ userId: "ann", attended: true });
  });

  it("hands a seat the meeting as a calendar file that follows each change, and nobody else", async () => {
    await seedUser("out");
    const id = (await meet({ locationName: "The Owl Cafe" })).body.meeting.id;
    const file = () => api(`/meetings/${id}.ics`, { user: "ann" });
    const first = await file();
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(first.headers.get("content-disposition")).toMatch(
      /^attachment; filename=".+-meeting\.ics"$/,
    );
    expect(first.text).toContain(`UID:meeting-${id}@foxing.app`);
    expect(first.text).toContain("SUMMARY:Chapter night (Thursday readers)");
    expect(first.text).toContain("SEQUENCE:0");
    await change(id, "lead", { locationName: "Upstairs" });
    await post(`/meetings/${id}/cancel`, "lead");
    const off = (await file()).text;
    expect(off).toContain("SEQUENCE:2");
    expect(off).toContain("STATUS:CANCELLED");
    expect((await api(`/meetings/${id}.ics`, { user: "out" })).status).toBe(404);
    expect((await api("/meetings/nope.ics", { user: "ann" })).status).toBe(404);
  });

  it("gives each meeting one thread, made on first use", async () => {
    const id = (await meet()).body.meeting.id;
    expect((await shown(id)).threadId).toBeNull();
    const first = await post<{ threadId: string }>(`/meetings/${id}/thread`, "ann");
    const again = await post<{ threadId: string }>(`/meetings/${id}/thread`, "bob");
    expect(again.body.threadId).toBe(first.body.threadId);
    expect((await shown(id)).threadId).toBe(first.body.threadId);

    // It is the meeting's: opening it first does not make it Ann's to delete, and it outlives whoever called the meeting.
    const thread = `/threads/${first.body.threadId}`;
    expect((await api<W.ReadThreadPage>(thread, { user: "ann" })).body.thread.ofMeeting).toBe(true);
    expect((await api(thread, { method: "DELETE", user: "ann" })).status).toBe(404);
    const own = (await meet({}, "bob")).body.meeting.id;
    const { threadId } = (await post<{ threadId: string }>(`/meetings/${own}/thread`, "cy")).body;
    await post(`/threads/${threadId}/posts`, "cy", { content: "See you there." });
    expect((await api(`/threads/${threadId}`, { method: "DELETE", user: "bob" })).status).toBe(404);
    await deleteAccount(db(), "bob", {}, noMoney(), []);
    const talk = await api<W.ReadThreadPage>(`/threads/${threadId}`, { user: "cy" });
    expect(talk.body.posts).toHaveLength(1);

    expect((await api(thread, { method: "DELETE", user: "lead" })).status).toBe(200);
    expect((await post(`/meetings/${id}/thread`, "ann")).status).toBe(409);
  });
});
