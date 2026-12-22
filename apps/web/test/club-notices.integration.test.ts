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

describe("a meeting as a calendar file", () => {
  const meeting = {
    id: "m1",
    title: "Chapter 12; wine, cheese",
    description: "Bring a question.\nRead to the end of chapter 12.",
    meetingDate: new Date(Date.UTC(2027, 0, 8, 1)),
    endDate: null,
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
      "METHOD:PUBLISH",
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

  it("folds a long line at 75 bytes and keeps every character", () => {
    const text = file({ description: "é".repeat(120) });
    const lines = text.split("\r\n");
    expect(lines.every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(text.replace(/\r\n /g, "")).toContain("é".repeat(120));
  });

  it("an edit raises the sequence, and calling it off cancels it in the calendar", () => {
    expect(file({}, 3)).toContain("\r\nSEQUENCE:3\r\n");
    const off = file({ isCancelled: true }, 3);
    expect(off).toContain("\r\nMETHOD:CANCEL\r\n");
    expect(off).toContain("\r\nSEQUENCE:4\r\n");
    expect(off).toContain("\r\nSTATUS:CANCELLED\r\n");
  });
});
