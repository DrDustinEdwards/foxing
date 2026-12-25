// A meeting's video room: every rule the server checks before it gives a token, against a stand-in for the video service (no network).
import { schema, video, videoRooms, type RoomClient } from "@foxing/core";
import type { RoomJoin, RoomStatus } from "@foxing/types";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { callApi, seedUser, testApi, db, wipe } from "./test-api";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const ago = (ms: number) => new Date(Date.now() - ms);
const ADULT = { adultConfirmedAt: ago(30 * DAY) };

/** The video service, standing in: it records what it was asked and hands out tokens that name the person. */
function fakeRooms() {
  const asked: string[] = [];
  let n = 0;
  const client: RoomClient = {
    ensurePresets: async () => void asked.push("presets"),
    createRoom: async () => {
      asked.push("create");
      return { roomId: `room${++n}` };
    },
    addParticipant: async (roomId, p) => {
      asked.push(
        `add ${roomId} ${p.userId} ${p.host ? "host" : "member"} ${p.expiresAt.getTime()}`,
      );
      return { participantId: `p-${p.userId}`, token: `token-${p.userId}` };
    },
    refreshToken: async (roomId, id) => {
      asked.push(`refresh ${roomId} ${id}`);
      return { token: `again-${id}` };
    },
    removeParticipant: async (roomId, id) => void asked.push(`remove ${roomId} ${id}`),
    closeRoom: async (roomId) => void asked.push(`close ${roomId}`),
  };
  return { client, asked };
}

let rooms = fakeRooms();
const api = (client: RoomClient | null = rooms.client) =>
  testApi({ resolveRooms: () => client, checkAdminAccess: async () => true });
const call = (path: string, req?: Parameters<typeof callApi>[2]) => callApi(api(), path, req);
const join = (user: string, meeting = "m1") =>
  call(`/meetings/${meeting}/room/join`, { method: "POST", user });
const status = async (user: string) =>
  (await (await call("/meetings/m1/room", { user })).json()) as RoomStatus;
const detail = async (res: Response) => ((await res.json()) as { detail: string }).detail;

const meeting = (set: Partial<typeof schema.clubMeetings.$inferInsert>) =>
  db().update(schema.clubMeetings).set(set).where(eq(schema.clubMeetings.id, "m1"));
const profile = (id: string, set: Partial<typeof schema.profiles.$inferInsert>) =>
  db().update(schema.profiles).set(set).where(eq(schema.profiles.id, id));
const seat = (userId: string, set: Partial<typeof schema.clubMembers.$inferInsert>) =>
  db()
    .update(schema.clubMembers)
    .set(set)
    .where(and(eq(schema.clubMembers.clubId, "c1"), eq(schema.clubMembers.userId, userId)));

describe("video rooms", () => {
  beforeEach(async () => {
    rooms = fakeRooms();
    const d = db();
    await wipe();
    await seedUser("host", "plus", ADULT);
    for (const id of ["mem", "new", "out"]) await seedUser(id, "free", ADULT);
    await seedUser("admin");
    await d.insert(schema.clubs).values({
      id: "c1",
      name: "Night readers",
      creatorId: "host",
      visibility: "private",
      publishedAt: ago(10 * DAY),
    });
    await d.insert(schema.clubMembers).values([
      { clubId: "c1", userId: "host", role: "owner", joinedAt: ago(10 * DAY) },
      { clubId: "c1", userId: "mem", joinedAt: ago(2 * DAY) },
      { clubId: "c1", userId: "new", joinedAt: ago(60 * MIN) },
    ]);
    // Starts in five minutes and runs an hour: inside the 15 minutes the room may open early.
    await d.insert(schema.clubMeetings).values({
      id: "m1",
      clubId: "c1",
      createdBy: "host",
      title: "Chapter nine",
      meetingDate: new Date(Date.now() + 5 * MIN),
      endDate: new Date(Date.now() + 65 * MIN),
      videoRoom: true,
    });
  });

  it("gives nobody a token before the host opens the room, and the host's join opens it", async () => {
    const early = await join("mem");
    expect(early.status).toBe(409);
    expect(await detail(early)).toBe("The host has not opened the room yet.");
    expect(rooms.asked).toEqual([]);
    expect(await status("mem")).toMatchObject({
      state: "waiting_for_host",
      isHost: false,
      refusal: null,
    });

    const opened = (await (await join("host")).json()) as RoomJoin;
    expect(opened).toMatchObject({ token: "token-host", host: true, kind: "meeting" });
    expect(rooms.asked.slice(0, 2)).toEqual(["presets", "create"]);
    expect(rooms.asked[2]).toBe(`add room1 host host ${opened.endsAt}`);

    const member = (await (await join("mem")).json()) as RoomJoin;
    expect(member).toMatchObject({ token: "token-mem", host: false });
    expect(await status("mem")).toMatchObject({ state: "open" });
    // Coming back is the same place in the room, not a second one.
    expect(((await (await join("mem")).json()) as RoomJoin).token).toBe("again-p-mem");
    expect(rooms.asked.filter((a) => a === "create")).toHaveLength(1);
  });

  it("caps the room's length at two hours past the meeting's time", async () => {
    const start = Date.now() + 5 * MIN;
    await meeting({ meetingDate: new Date(start), endDate: new Date(start + 6 * 60 * MIN) });
    expect((await status("host")).endsAt).toBe(start + videoRooms.ROOM_MAX_MS);
  });

  it("opens only for a scheduled meeting, 15 minutes early at most, and never after its end", async () => {
    await meeting({ meetingDate: new Date(Date.now() + 60 * MIN), endDate: null });
    expect(await detail(await join("host"))).toBe("The room opens 15 minutes before the meeting.");
    await meeting({ meetingDate: ago(3 * 60 * MIN) });
    expect(await detail(await join("host"))).toBe("This call has ended.");
    await meeting({ meetingDate: new Date(Date.now() + MIN), isCancelled: true });
    expect(await detail(await join("host"))).toBe("This meeting was called off.");
    // A meeting with no room has none to ask about.
    await meeting({ isCancelled: false, videoRoom: false });
    expect((await join("host")).status).toBe(404);
    expect(rooms.asked).toEqual([]);
  });

  it("needs a host with Plus: whoever leads the club now, or hosts the meeting", async () => {
    await profile("host", { subscriptionTier: "free" });
    const res = await join("host");
    expect(res.status).toBe(403);
    expect(await detail(res)).toBe("Hosting a video room is a Foxing Plus feature.");
    // The door says so before they press it.
    expect((await status("host")).refusal?.code).toBe("plus_required");
    // Whoever made the meeting is no host once they neither lead nor host it.
    await profile("host", { subscriptionTier: "plus" });
    await seat("host", { role: "member" });
    expect(await detail(await join("host"))).toBe("The host has not opened the room yet.");
    // A member with Plus waits like anyone, until the meeting is theirs to host.
    await profile("mem", { subscriptionTier: "plus" });
    expect(await detail(await join("mem"))).toBe("The host has not opened the room yet.");
    expect(rooms.asked).toEqual([]);
    await meeting({ hostId: "mem" });
    expect((await status("mem")).isHost).toBe(true);
    // Any leader is one too, whoever hosts.
    await meeting({ hostId: null });
    await seat("mem", { role: "moderator" });
    expect((await (await join("mem")).json()) as RoomJoin).toMatchObject({ host: true });
  });

  it("is for private clubs, adults, and members of at least a day", async () => {
    await join("host");
    expect(await detail(await join("new"))).toBe(
      "You can join a call once you have been a member for a day.",
    );
    await profile("mem", { adultConfirmedAt: null });
    const minor = await join("mem");
    expect(minor.status).toBe(403);
    expect(((await minor.json()) as { code: string }).code).toBe("adult_required");
    // Someone with no seat is told there is no such meeting.
    expect((await join("out")).status).toBe(404);
    expect((await call("/meetings/m1/room", { user: "out" })).status).toBe(404);
    await db().update(schema.clubs).set({ visibility: "public" });
    await profile("mem", ADULT);
    expect(await detail(await join("mem"))).toBe("Video rooms are for private clubs only for now.");
    expect(rooms.asked.filter((a) => a.startsWith("add"))).toHaveLength(1);
  });

  it("keeps the host's removal: the person is put out and not let back into that call", async () => {
    await join("host");
    await join("mem");
    const body = { userId: "mem" };
    expect(
      (await call("/meetings/m1/room/remove", { method: "POST", user: "mem", body })).status,
    ).toBe(403);
    expect(
      (await call("/meetings/m1/room/remove", { method: "POST", user: "host", body })).status,
    ).toBe(200);
    expect(rooms.asked.at(-1)).toBe("remove room1 p-mem");
    expect(await detail(await join("mem"))).toBe("The host removed you from this call.");
  });

  it("takes a report from inside the call, and an upheld one ends video everywhere for that person", async () => {
    await join("host");
    await join("mem");
    const report = (user: string, targetId: string) =>
      call("/reports", {
        method: "POST",
        user,
        body: { targetType: "video_call", targetId, reason: "harassment" },
      });
    expect((await report("out", "m1:mem")).status).toBe(404);
    expect((await report("host", "m1:host")).status).toBe(422);
    expect((await report("host", "m1:out")).status).toBe(404);
    expect((await report("host", "m1:mem")).status).toBe(201);
    const [row] = await db().select().from(schema.reports);
    expect(row).toMatchObject({
      reporterId: "host",
      reportedUserId: "mem",
      targetType: "video_call",
      clubId: null,
      reportedText: 'In the video room of "Chapter nine" (Night readers)',
    });

    const upheld = await callApi(api(), `/admin/reports/${row.id}`, {
      method: "POST",
      user: "admin",
      body: { status: "actioned" },
    });
    expect(upheld.status).toBe(200);
    expect(rooms.asked.at(-1)).toBe("remove room1 p-mem");
    expect(await detail(await join("mem"))).toBe("You cannot use video rooms on Foxing.");
    expect((await status("mem")).refusal?.code).toBe("forbidden");
  });

  it("caps the people in a room and the rooms a club opens in 30 days", async () => {
    await join("host");
    const d = db();
    for (let i = 0; i < video.ROOM_MAX_PEOPLE - 1; i++) {
      await seedUser(`u${i}`, "free", ADULT);
      await d.insert(schema.clubMeetingRsvps).values({
        meetingId: "m1",
        userId: `u${i}`,
        status: "going",
        roomParticipantId: `p${i}`,
      });
    }
    expect(await detail(await join("mem"))).toBe("This call is full: a room holds 25 people.");

    for (let i = 0; i < videoRooms.ROOMS_PER_MONTH; i++) {
      await d.insert(schema.clubMeetings).values({
        clubId: "c1",
        createdBy: "host",
        title: `Earlier ${i}`,
        meetingDate: ago(DAY),
        videoRoom: true,
        roomOpenedAt: ago(DAY),
      });
    }
    await meeting({ roomId: null, roomOpenedAt: null });
    expect(await detail(await join("host"))).toBe(
      "A club can open 8 video rooms in 30 days, and this one has.",
    );
  });

  it("lets only the host close the room, and the sweep shuts one whose time is up", async () => {
    await join("host");
    expect((await call("/meetings/m1/room/close", { method: "POST", user: "mem" })).status).toBe(
      403,
    );
    expect(await videoRooms.closeEndedRooms(db(), rooms.client)).toEqual({ closed: 0 });
    await meeting({ meetingDate: ago(3 * 60 * MIN), endDate: null });
    // The service fails: the room is not marked closed, and the next sweep tries again.
    const down = { ...rooms.client, closeRoom: () => Promise.reject(new Error("down")) };
    expect(await videoRooms.closeEndedRooms(db(), down)).toEqual({ closed: 0 });
    expect(await videoRooms.closeEndedRooms(db(), rooms.client)).toEqual({ closed: 1 });
    expect(rooms.asked.at(-1)).toBe("close room1");
    expect(await videoRooms.closeEndedRooms(db(), rooms.client)).toEqual({ closed: 0 });
    // A meeting called off while its room is open is shut at the next sweep, whatever the clock says.
    await meeting({
      meetingDate: new Date(Date.now() + MIN),
      roomClosedAt: null,
      isCancelled: true,
    });
    expect(await videoRooms.closeEndedRooms(db(), rooms.client)).toEqual({ closed: 1 });
    expect(await videoRooms.closeEndedRooms(db(), null)).toEqual({
      skipped: "RealtimeKit is not set up",
    });

    await meeting({ roomClosedAt: null, isCancelled: false });
    expect((await call("/meetings/m1/room/close", { method: "POST", user: "host" })).status).toBe(
      200,
    );
    expect(await status("mem")).toMatchObject({ state: "ended" });
    expect(await detail(await join("mem"))).toBe("This call has ended.");
  });

  it("gives a meeting a room only in a private club and to someone with Plus", async () => {
    const make = (user: string) =>
      call("/reads/c1/meetings", {
        method: "POST",
        user,
        body: {
          title: "Quiet hour",
          meetingDate: Date.now() + DAY,
          kind: "reading_hour",
          videoRoom: true,
        },
      });
    const made = await make("host");
    expect(made.status).toBe(201);
    expect(((await made.json()) as { meeting: object }).meeting).toMatchObject({
      kind: "reading_hour",
      videoRoom: true,
    });
    await profile("host", { subscriptionTier: "free" });
    expect((await make("host")).status).toBe(403);
  });

  it("fails closed when the video service's settings are missing", async () => {
    const res = await callApi(api(null), "/meetings/m1/room/join", {
      method: "POST",
      user: "host",
    });
    expect(res.status).toBe(503);
    expect(await detail(res)).toBe("Video rooms are not set up on Foxing yet.");
    const [row] = await db()
      .select()
      .from(schema.clubMeetings)
      .where(eq(schema.clubMeetings.id, "m1"));
    expect(row.roomId).toBeNull();
    for (const missing of [
      "REALTIMEKIT_ACCOUNT_ID",
      "REALTIMEKIT_APP_ID",
      "REALTIMEKIT_API_TOKEN",
    ]) {
      const all = {
        REALTIMEKIT_ACCOUNT_ID: "acct",
        REALTIMEKIT_APP_ID: "app",
        REALTIMEKIT_API_TOKEN: "key",
      };
      expect(video.roomClient({ ...all, [missing]: "" })).toBeNull();
    }
  });
});

describe("the RealtimeKit client", () => {
  const sent: { method: string; url: string; auth: string | null; body: unknown }[] = [];
  const answers: Record<string, unknown> = {
    "GET /presets": [{ name: video.HOST_PRESET }],
    "POST /meetings": { id: "rk-meeting" },
    "POST /meetings/rk-meeting/participants": { id: "rk-person", token: "rk-token" },
  };
  const client = video.roomClient(
    {
      REALTIMEKIT_ACCOUNT_ID: "acct",
      REALTIMEKIT_APP_ID: "app",
      REALTIMEKIT_API_TOKEN: "sample-key",
    },
    async (url, init) => {
      const path = url.replace(
        "https://api.cloudflare.com/client/v4/accounts/acct/realtime/kit/app",
        "",
      );
      sent.push({
        method: init.method ?? "GET",
        url: path,
        auth: new Headers(init.headers).get("Authorization"),
        body: init.body ? JSON.parse(init.body as string) : undefined,
      });
      const key = `${init.method} ${path.split("?")[0]}`;
      if (path.includes("/active-session/")) return new Response("{}", { status: 404 });
      if (path === "/meetings/broken/participants") return new Response("no", { status: 500 });
      return Response.json({ success: true, data: answers[key] ?? {} });
    },
  ) as RoomClient;

  beforeEach(() => void sent.splice(0));

  it("makes only the missing preset, with no recording, screen sharing or chat in either", async () => {
    await client.ensurePresets();
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual([
      "GET /presets?search=foxing_&per_page=50",
      "POST /presets",
    ]);
    expect(sent.every((s) => s.auth === "Bearer sample-key")).toBe(true);
    for (const preset of video.roomPresets()) {
      expect(preset.config.max_screenshare_count).toBe(0);
      expect(preset.permissions).toMatchObject({
        can_record: false,
        can_livestream: false,
        recorder_type: "NONE",
        media: { screenshare: { can_produce: "NOT_ALLOWED" } },
        chat: { public: { can_send: false }, private: { can_send: false } },
      });
    }
    const [host, member] = video.roomPresets();
    expect(sent[1].body).toMatchObject({ name: video.MEMBER_PRESET });
    expect(host.permissions).toMatchObject({
      waiting_room_type: "SKIP",
      accept_waiting_requests: true,
    });
    expect(member.permissions).toMatchObject({
      waiting_room_type: "SKIP_ON_ACCEPT",
      accept_waiting_requests: false,
    });
  });

  it("makes a room that records nothing and a token that ends with the room", async () => {
    expect(await client.createRoom("Chapter nine")).toEqual({ roomId: "rk-meeting" });
    expect(sent[0].body).toMatchObject({
      title: "Chapter nine",
      record_on_start: false,
      persist_chat: false,
    });
    const expiresAt = new Date("2027-01-05T20:00:00Z");
    const added = await client.addParticipant("rk-meeting", {
      userId: "u1",
      name: "Una",
      host: false,
      expiresAt,
    });
    expect(added).toEqual({ participantId: "rk-person", token: "rk-token" });
    expect(sent[1].body).toEqual({
      custom_participant_id: "u1",
      name: "Una",
      preset_name: video.MEMBER_PRESET,
      token: { expires_on: "2027-01-05T20:00:00.000Z" },
    });
  });

  it("closes a room with no live call without failing, and says only that the service failed when it does", async () => {
    await client.closeRoom("rk-meeting");
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual([
      "POST /meetings/rk-meeting/active-session/kick-all",
      "PATCH /meetings/rk-meeting",
    ]);
    expect(sent[1].body).toEqual({ status: "INACTIVE" });
    await expect(
      client.addParticipant("broken", {
        userId: "u1",
        name: "Una",
        host: false,
        expiresAt: new Date(),
      }),
    ).rejects.toMatchObject({
      status: 502,
      message: "The video service did not answer. Try again.",
    });
  });
});
