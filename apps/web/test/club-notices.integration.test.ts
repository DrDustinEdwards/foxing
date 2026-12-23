import { env } from "cloudflare:test";
import { clubSweeps, createDb, emit, meetingCalendar, schema, seatsDomain } from "@foxing/core";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, seedUser, testApi } from "./test-api";

const db = () => createDb(env.DB);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// 2027-01-06 18:00 UTC, noon in Chicago.
const NOW = Date.UTC(2027, 0, 6, 18);

async function group() {
  for (const id of ["lead", "ann", "bo"]) await seedUser(id, "free");
  const d = db();
  await d
    .update(schema.profiles)
    .set({ timezone: "America/Chicago" })
    .where(eq(schema.profiles.id, "ann"));
  await d.insert(schema.clubs).values({
    id: "g1",
    name: "Thursday readers",
    slug: "g1",
    creatorId: "lead",
    publishedAt: new Date(NOW - 30 * DAY),
  });
  for (const [userId, role] of [
    ["lead", "owner"],
    ["ann", "member"],
    ["bo", "member"],
  ] as const)
    await d.insert(schema.clubMembers).values({ clubId: "g1", userId, role, status: "active" });
}

async function meeting(id: string, inMs: number, madeAgoMs: number) {
  await db()
    .insert(schema.clubMeetings)
    .values({
      id,
      clubId: "g1",
      createdBy: "lead",
      title: "Chapter 12",
      meetingDate: new Date(NOW + inMs),
      createdAt: new Date(NOW - madeAgoMs),
      updatedAt: new Date(NOW - madeAgoMs),
    });
}

const told = async (type: "meeting_reminder" | "poll") =>
  (await db().select().from(schema.notifications).where(eq(schema.notifications.type, type))).sort(
    (a, b) => a.userId.localeCompare(b.userId),
  );

describe("what a group's polls and meetings do by the clock", () => {
  beforeEach(async () => {
    const d = db();
    for (const t of [
      schema.notifications,
      schema.clubPollVotes,
      schema.clubPolls,
      schema.clubMeetingRsvps,
      schema.clubMeetings,
      schema.clubMembers,
      schema.clubs,
      schema.user,
    ])
      await d.delete(t);
    await group();
  });

  it("reminds every seat a day before, once, on their own clock, but not who is not going", async () => {
    await meeting("m1", DAY - HOUR, 3 * DAY);
    await db()
      .insert(schema.clubMeetingRsvps)
      .values([
        { meetingId: "m1", userId: "bo", status: "not_going" },
        { meetingId: "m1", userId: "lead", status: "maybe" },
      ]);

    expect(await clubSweeps.writeMeetingReminders(db(), NOW)).toBe(2);
    expect(await clubSweeps.writeMeetingReminders(db(), NOW + 5 * 60_000)).toBe(0);
    const rows = await told("meeting_reminder");
    expect(rows.map((r) => r.userId)).toEqual(["ann", "lead"]);
    expect(rows[0]).toMatchObject({
      title: "Chapter 12 is tomorrow",
      body: "Thursday, January 7 at 11:00 AM, Thursday readers",
      data: { meetingId: "m1", clubId: "g1" },
    });
  });

  it("reminds a week before and again a day before", async () => {
    await meeting("m1", 7 * DAY - HOUR, 20 * DAY);
    expect(await clubSweeps.writeMeetingReminders(db(), NOW)).toBe(3);
    expect((await told("meeting_reminder"))[0]?.title).toBe("Chapter 12 is in a week");
    expect(await clubSweeps.writeMeetingReminders(db(), NOW + 3 * DAY)).toBe(0);
    expect(await clubSweeps.writeMeetingReminders(db(), NOW + 6 * DAY)).toBe(3);
  });

  it("says today when the day has come, and nothing for a group that is a draft or was called off", async () => {
    // The meeting is at 9 PM on January 6 in Chicago, which is 3 AM on the 7th in UTC. The run comes five hours late, at 2 AM
    // in Chicago on the 6th.
    await meeting("m1", 9 * HOUR, 3 * DAY);
    const late = NOW - 10 * HOUR;
    expect(await clubSweeps.writeMeetingReminders(db(), late)).toBe(3);
    const rows = await told("meeting_reminder");
    expect(rows.find((r) => r.userId === "ann")?.title).toBe("Chapter 12 is today");
    expect(rows.find((r) => r.userId === "lead")?.title).toBe("Chapter 12 is tomorrow");

    await db().delete(schema.notifications);
    await db()
      .update(schema.clubs)
      .set({ cancelledAt: new Date(NOW) }); // codespell:ignore
    expect(await clubSweeps.writeMeetingReminders(db(), late)).toBe(0);
    await db().update(schema.clubs).set({ cancelledAt: null, publishedAt: null }); // codespell:ignore
    expect(await clubSweeps.writeMeetingReminders(db(), late)).toBe(0);
  });

  it("says nothing for a meeting called off, one made inside the day, or one whose moment is long past", async () => {
    await meeting("off", DAY - HOUR, 3 * DAY);
    await db().update(schema.clubMeetings).set({ isCancelled: true });
    await meeting("tonight", 5 * HOUR, HOUR);
    await meeting("missed", DAY - 7 * HOUR, 3 * DAY);
    expect(await clubSweeps.writeMeetingReminders(db(), NOW)).toBe(0);
  });

  it("closes a poll at its closing time and tells everyone, the maker too, once", async () => {
    const options = [
      { id: "a", label: "Emma" },
      { id: "b", label: "Persuasion" },
    ];
    const poll = { clubId: "g1", createdBy: "lead", options };
    await db()
      .insert(schema.clubPolls)
      .values([
        { ...poll, id: "due", title: "Next book", closesAt: new Date(NOW - 60_000) },
        { ...poll, id: "later", title: "Later", closesAt: new Date(NOW + HOUR) },
        { ...poll, id: "open", title: "No closing time" },
        { ...poll, id: "old", title: "Long past", closesAt: new Date(NOW - 3 * DAY) },
      ]);
    await db()
      .insert(schema.clubPollVotes)
      .values({ pollId: "due", userId: "ann", ranks: ["b"] });

    expect(await clubSweeps.closeDuePolls(db(), NOW)).toBe(1);
    expect(await clubSweeps.closeDuePolls(db(), NOW)).toBe(0);
    const polls = await db().select().from(schema.clubPolls);
    expect(polls.filter((p) => p.isClosed).map((p) => p.id)).toEqual(["due"]);
    const rows = await told("poll");
    expect(rows.map((r) => r.userId)).toEqual(["ann", "bo", "lead"]);
    expect(rows[0]?.data).toMatchObject({ pollId: "due", clubId: "g1", result: { winnerId: "b" } });
    expect(rows[0]).toMatchObject({ title: "Poll closed", body: "Next book: Persuasion won." });
  });

  it("a poll the leader closed just before its time is not closed or told again", async () => {
    await db()
      .insert(schema.clubPolls)
      .values({
        id: "due",
        clubId: "g1",
        createdBy: "lead",
        title: "Next book",
        options: [{ id: "a", label: "Emma" }],
        closesAt: new Date(NOW - 60_000),
      });
    const close = async () =>
      (await callApi(testApi(), "/polls/due/close", { method: "POST", user: "lead" })).status;
    expect(await close()).toBe(200);
    expect(await clubSweeps.closeDuePolls(db(), NOW)).toBe(0);
    expect(await close()).toBe(409);
    // The leader pressed the button, so the other two seats are told, once.
    expect((await told("poll")).map((r) => r.userId)).toEqual(["ann", "bo"]);
  });
});

describe("the bell on a group", () => {
  beforeEach(async () => {
    const d = db();
    for (const t of [
      schema.notifications,
      schema.clubMeetings,
      schema.clubMembers,
      schema.clubs,
      schema.user,
    ])
      await d.delete(t);
    await group();
  });

  const bell = (user: string, notify: string) =>
    callApi(testApi(), "/reads/g1/seats/me", { method: "PATCH", user, body: { notify } });

  it("a reader sets it on their own seat, and only to a bell there is", async () => {
    const res = await bell("ann", "replies");
    expect(((await res.json()) as { seat: { notify: string } }).seat.notify).toBe("replies");
    expect((await bell("ann", "loud")).status).toBe(422);
  });

  it("quiets the group's talk: replies still reach 'replies', nothing reaches 'off', a seat's own news always comes", async () => {
    await bell("ann", "replies");
    await bell("bo", "off");
    const everyone = ["lead", "ann", "bo"];
    const actor = { userId: "lead" };
    await emit(db(), "club.poll.created", actor, {
      recipientIds: everyone,
      clubId: "g1",
      clubName: "Thursday readers",
      pollTitle: "Next book",
      pollId: "p1",
    });
    await emit(db(), "club.post.created", actor, {
      notify: [
        { userId: "ann", type: "post_reply" },
        { userId: "bo", type: "post_reply" },
      ],
      clubId: "g1",
      threadId: "t1",
      threadTitle: "Chapter 3",
    });
    await emit(db(), "read.changed", actor, {
      recipientIds: everyone,
      readId: "g1",
      readTitle: "Thursday readers",
    });

    const rows = await db().select().from(schema.notifications);
    const got = (userId: string) =>
      rows
        .filter((r) => r.userId === userId)
        .map((r) => r.type)
        .sort();
    expect(got("lead")).toEqual(["poll", "read_changed"]);
    expect(got("ann")).toEqual(["post_reply", "read_changed"]);
    expect(got("bo")).toEqual(["read_changed"]);
  });

  it("a meeting reminds only the seats whose bell is on", async () => {
    await bell("ann", "replies");
    await bell("bo", "off");
    await meeting("m1", DAY - HOUR, 3 * DAY);
    expect(await clubSweeps.writeMeetingReminders(db(), NOW)).toBe(1);
    expect((await told("meeting_reminder")).map((r) => r.userId)).toEqual(["lead"]);
  });
});

describe("the waiting list", () => {
  beforeEach(async () => {
    const d = db();
    for (const t of [schema.notifications, schema.clubMembers, schema.clubs, schema.user])
      await d.delete(t);
    await group();
    for (const id of ["cy", "di"]) await seedUser(id, "free");
    await d.update(schema.clubs).set({ maxMembers: 3 });
    await d.insert(schema.clubMembers).values([
      { clubId: "g1", userId: "di", status: "waitlisted", requestedAt: new Date(NOW - HOUR) },
      { clubId: "g1", userId: "cy", status: "waitlisted", requestedAt: new Date(NOW - DAY) },
    ]);
  });

  const statusOf = async (userId: string) =>
    (await db().select().from(schema.clubMembers).where(eq(schema.clubMembers.userId, userId)))[0]
      ?.status;

  it("stays as it is while the read is full", async () => {
    expect(await seatsDomain.seatTheWaiting(db(), new Date(NOW))).toBe(0);
    expect(await statusOf("cy")).toBe("waitlisted");
  });

  it("when a seat frees, whoever waited longest gets it and is told; the next still waits", async () => {
    await db()
      .update(schema.clubMembers)
      .set({ status: "left" })
      .where(eq(schema.clubMembers.userId, "bo"));
    expect(await seatsDomain.seatTheWaiting(db(), new Date(NOW))).toBe(1);
    expect([await statusOf("cy"), await statusOf("di")]).toEqual(["active", "waitlisted"]);
    const [note] = await db()
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, "cy"));
    expect(note).toMatchObject({
      title: "A seat opened for you",
      body: "You are off the waiting list for Thursday readers.",
    });
  });

  it("a seat is not given back to someone removed while the line was moving", async () => {
    await db()
      .update(schema.clubMembers)
      .set({ status: "left" })
      .where(eq(schema.clubMembers.userId, "bo"));
    await db()
      .update(schema.clubMembers)
      .set({ status: "banned" })
      .where(eq(schema.clubMembers.userId, "cy"));
    expect(await seatsDomain.seatTheWaiting(db(), new Date(NOW))).toBe(1);
    expect([await statusOf("cy"), await statusOf("di")]).toEqual(["banned", "active"]);
  });

  it("a newcomer goes behind the line, and someone who comes back goes to its end", async () => {
    await db().update(schema.clubs).set({ maxMembers: 4 });
    // Joining stamps the real time, so the two already waiting are put before it.
    for (const [userId, ago] of [
      ["cy", DAY],
      ["di", HOUR],
    ] as const)
      await db()
        .update(schema.clubMembers)
        .set({ requestedAt: new Date(Date.now() - ago) })
        .where(eq(schema.clubMembers.userId, userId));
    await seedUser("ed", "free");
    const join = (user: string) => callApi(testApi(), "/reads/g1/join", { method: "POST", user });
    expect((await join("ed")).status).toBe(201);
    expect(await statusOf("ed")).toBe("waitlisted");
    // bo left long ago with no place in line; coming back, bo waits behind everyone.
    await db()
      .update(schema.clubMembers)
      .set({ status: "left", requestedAt: null })
      .where(eq(schema.clubMembers.userId, "bo"));
    await join("bo");
    expect(await seatsDomain.seatTheWaiting(db(), new Date())).toBe(2);
    expect(await Promise.all(["cy", "di", "ed", "bo"].map(statusOf))).toEqual([
      "active",
      "active",
      "waitlisted",
      "waitlisted",
    ]);
  });

  it("nobody is seated by the clock once the leader approves each reader", async () => {
    await db().update(schema.clubs).set({ maxMembers: 9, memberApproval: true });
    expect(await seatsDomain.seatTheWaiting(db(), new Date(NOW))).toBe(0);
  });

  it("the leaders see the line in order, each person with what they answered", async () => {
    await db()
      .update(schema.clubs)
      .set({ joinQuestions: ["Why this book?", "Read it before?"] });
    await db()
      .update(schema.clubMembers)
      .set({ joinAnswers: ["It was my mother's.", " "] })
      .where(eq(schema.clubMembers.userId, "cy"));
    const res = await callApi(testApi(), "/reads/g1/people?status=waitlisted", { user: "lead" });
    const { people } = (await res.json()) as {
      people: { userId: string; leading: { answers: unknown[] } }[];
    };
    expect(people.map((p) => p.userId)).toEqual(["cy", "di"]);
    expect(people[0]?.leading.answers).toEqual([
      { question: "Why this book?", answer: "It was my mother's." },
    ]);
    const asReader = await callApi(testApi(), "/reads/g1/people", { user: "ann" });
    expect(JSON.stringify(await asReader.json())).not.toContain("mother");
  });

  it("a priced read holds the seat to be paid for, and says so", async () => {
    await db().update(schema.clubs).set({ maxMembers: 4, priceCents: 500 });
    expect(await seatsDomain.seatTheWaiting(db(), new Date(NOW))).toBe(1);
    expect(await seatsDomain.seatTheWaiting(db(), new Date(NOW + 5 * 60_000))).toBe(0);
    expect([await statusOf("cy"), await statusOf("di")]).toEqual(["pending_payment", "waitlisted"]);
    const [note] = await db()
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, "cy"));
    expect(note?.body).toBe(
      "You are off the waiting list for Thursday readers. Pay within 72 hours to keep it.",
    );
  });
});

describe("Add to calendar", () => {
  beforeEach(async () => {
    const d = db();
    for (const t of [schema.clubMeetings, schema.clubMembers, schema.clubs, schema.user])
      await d.delete(t);
    await group();
    await seedUser("out", "free");
    await meeting("m1", 2 * DAY, DAY);
  });

  it("gives a seat the meeting's file, and nobody else", async () => {
    const res = await callApi(testApi(), "/meetings/m1.ics", { user: "ann" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="g1-meeting.ics"');
    const text = await res.text();
    expect(text).toContain("UID:meeting-m1@foxing.app");
    expect(text).toContain("SUMMARY:Chapter 12 (Thursday readers)");
    expect((await callApi(testApi(), "/meetings/m1.ics", { user: "out" })).status).toBe(404);
    expect((await callApi(testApi(), "/meetings/nope.ics", { user: "ann" })).status).toBe(404);
  });
});

describe("a meeting as a calendar file", () => {
  const meeting = {
    id: "m1",
    title: "Chapter 12; wine, cheese",
    description: "Bring a question.\nRead to the end of chapter 12.",
    meetingDate: new Date(Date.UTC(2027, 0, 8, 1)),
    endDate: null as Date | null,
    locationName: "The Blue Door",
    locationAddress: "12 Elm Street, Waco",
    locationUrl: null,
    isCancelled: false,
  };
  const file = (over: Partial<typeof meeting> = {}, revision = 0) =>
    meetingCalendar.calendarText({
      meeting: { ...meeting, ...over },
      groupName: "Thursday readers",
      url: "https://foxing.app/reads/g1",
      revision,
      nowMs: NOW,
    });

  it("is one event in UTC with escaped text, an hour long when no end is given", () => {
    const lines = file().split("\r\n");
    expect(lines.slice(0, 4)).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Foxing//Meetings//EN",
      "BEGIN:VEVENT",
    ]);
    expect(lines).toEqual(
      expect.arrayContaining([
        "UID:meeting-m1@foxing.app",
        "DTSTAMP:20270106T180000Z",
        "SEQUENCE:0",
        "DTSTART:20270108T010000Z",
        "DTEND:20270108T020000Z",
        "SUMMARY:Chapter 12\\; wine\\, cheese (Thursday readers)",
        "LOCATION:The Blue Door\\, 12 Elm Street\\, Waco",
        "STATUS:CONFIRMED",
      ]),
    );
    expect(file().endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n")).toBe(true);
  });

  it("carries the reading, with the chapter's address", () => {
    const text = meetingCalendar
      .calendarText({
        meeting,
        groupName: "Thursday readers",
        url: "https://foxing.app/reads/g1",
        revision: 0,
        reading: { chapterTitle: "Chapter 12", url: "https://foxing.app/reads/emma/chapters/c12" },
        nowMs: NOW,
      })
      .replace(/\r\n /g, "");
    expect(text).toContain(
      "DESCRIPTION:Read to the end of Chapter 12: https://foxing.app/reads/emma/chapters/c12\\n\\nBring a question.",
    );
  });

  it("lets no typed text start a line of its own, and never ends before it starts", () => {
    const text = file({
      title: "Tea\rATTENDEE:mailto:x@example.com",
      endDate: new Date(Date.UTC(2027, 0, 7)),
    });
    expect(text).not.toMatch(/\r\nATTENDEE/);
    expect(text).not.toMatch(/\r(?!\n)/);
    expect(text).toContain("DTEND:20270108T020000Z");
  });

  it("folds a long line at 75 bytes and keeps every character", () => {
    const text = file({ description: "é".repeat(120) });
    const lines = text.split("\r\n");
    expect(lines.every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(text.replace(/\r\n /g, "")).toContain("é".repeat(120));
  });

  it("an edit raises the sequence, and calling it off cancels it in the calendar", () => {
    expect(file({}, 3)).toContain("\r\nSEQUENCE:3\r\n");
    // Calling it off is itself a change, so the meeting comes with its revision already raised.
    const off = file({ isCancelled: true }, 4);
    expect(off).toContain("\r\nSEQUENCE:4\r\n");
    expect(off).toContain("\r\nSTATUS:CANCELLED\r\n");
  });
});
