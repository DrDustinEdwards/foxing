import { env } from "cloudflare:test";
import type { ClubLiveHub } from "@foxing/api";
import { clubsRepo, schema } from "@foxing/core";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { type ClubRoom, clubRoomHub } from "../workers/club-room";
import { callApi, seatOf, seedBook, seedUser, testApi, db, wipe } from "./test-api";

// Captures live broadcasts without a real Durable Object.
function captureHub(): {
  hub: ClubLiveHub;
  sent: { clubId: string; message: { t: string; tallies?: Record<string, number> }[] }[];
} {
  const sent: { clubId: string; message: { t: string; tallies?: Record<string, number> }[] }[] = [];
  return {
    sent,
    hub: {
      async broadcast(clubId, message) {
        sent.push({ clubId, message: Array.isArray(message) ? message : [message] });
      },
      async connect() {
        return new Response(null, { status: 101 });
      },
    },
  };
}

function apiWith(hub?: ClubLiveHub) {
  return testApi({
    resolveHub: hub ? () => hub : undefined,
  });
}

const call = (path: string, req?: Parameters<typeof callApi>[2], hub?: ClubLiveHub) =>
  callApi(apiWith(hub), path, req);

/** A published read led by `user`, made as the reads code makes one. */
async function createClub(
  user: string,
  overrides: { visibility?: string; memberApproval?: boolean } = {},
) {
  // A read has a book; a published row without one is a book club (book-clubs.integration.test.ts).
  if (!(await db().select().from(schema.books).where(eq(schema.books.id, "tb"))).length)
    await seedBook("tb");
  return clubsRepo.createClub(db(), user, {
    name: "Test Club",
    publishedAt: new Date(),
    currentBookId: "tb",
    ...overrides,
  });
}

describe("a read's seats, polls, and invite code", () => {
  beforeEach(wipe);

  it("a private club's children and join-by-id are hidden from non-members; the invite code still works", async () => {
    await seedUser("owner_p");
    await seedUser("outsider");
    const club = await createClub("owner_p", { visibility: "private" });
    const id = club.id;

    const thread = await call(`/reads/${id}/threads`, {
      method: "POST",
      user: "owner_p",
      body: { title: "Members only" },
    });
    const threadId = ((await thread.json()) as { thread: { id: string } }).thread.id;
    for (const path of [`/reads/${id}`, `/threads/${threadId}`, `/reads/${id}/threads`])
      expect((await call(path, { user: "outsider" })).status, path).toBe(404);
    expect((await call(`/reads/${id}`)).status).toBe(404);
    expect((await call(`/threads/${threadId}`)).status).toBe(401);
    expect((await call(`/reads/${id}/join`, { method: "POST", user: "outsider" })).status).toBe(
      404,
    );

    const byCode = await call(`/join/${club.joinCode}`, { method: "POST", user: "outsider" });
    expect(byCode.status).toBe(201);
    expect((await call(`/reads/${id}`, { user: "outsider" })).status).toBe(200);

    // A private join is not a public activity row the feed would hand to followers.
    const joined = await db()
      .select()
      .from(schema.activityEvents)
      .where(eq(schema.activityEvents.targetId, id));
    expect(joined).toHaveLength(0);
  });

  it("join code lifecycle: rotate invalidates the old code, new one works", async () => {
    await seedUser("owner4");
    await seedUser("code_joiner");
    const club = await createClub("owner4");
    const oldCode = club.joinCode;

    const rotate = await call(`/reads/${club.id}/invite-code`, {
      method: "POST",
      user: "owner4",
    });
    const { joinCode: newCode } = (await rotate.json()) as { joinCode: string };
    expect(newCode).not.toBe(oldCode);

    const stale = await call(`/join/${oldCode}`, { method: "POST", user: "code_joiner" });
    expect(stale.status).toBe(404);

    const fresh = await call(`/join/${newCode}`, { method: "POST", user: "code_joiner" });
    expect(fresh.status).toBe(201);
  });

  it("poll: vote broadcasts a live tally, close computes + persists the result", async () => {
    await seedUser("owner6");
    await seedUser("voter6");
    const club = await createClub("owner6");
    await call(`/reads/${club.id}/join`, { method: "POST", user: "voter6" });

    // Making a poll or a meeting is the leaders'; a seat votes and answers. Without a seat neither is there.
    await seedUser("stranger6");
    const poll0 = { title: "Mine", options: ["a", "b"].map((id) => ({ id, label: id })) };
    for (const [user, status] of [
      ["voter6", 403],
      ["stranger6", 404],
    ] as const) {
      for (const [path, input] of [
        ["polls", poll0],
        ["meetings", { title: "Mine", meetingDate: Date.now() + 86_400_000 }],
      ] as const)
        expect(
          (await call(`/reads/${club.id}/${path}`, { method: "POST", user, body: input })).status,
          `${user} ${path}`,
        ).toBe(status);
    }

    const { hub, sent } = captureHub();
    const pollRes = await call(
      `/reads/${club.id}/polls`,
      {
        method: "POST",
        user: "owner6",
        body: {
          title: "Next read",
          options: [
            { id: "o1", label: "Book A" },
            { id: "o2", label: "Book B" },
          ],
        },
      },
      hub,
    );
    const { poll } = (await pollRes.json()) as { poll: { id: string } };

    await call(
      `/polls/${poll.id}/vote`,
      { method: "POST", user: "owner6", body: { ranks: ["o1"] } },
      hub,
    );
    await call(
      `/polls/${poll.id}/vote`,
      { method: "POST", user: "voter6", body: { ranks: ["o1"] } },
      hub,
    );
    const tallyMsg = sent.at(-1)?.message[0];
    expect(tallyMsg?.t).toBe("tally");
    if (tallyMsg?.t === "tally") expect(tallyMsg.tallies!.o1).toBe(2);

    const closeRes = await call(`/polls/${poll.id}/close`, { method: "POST", user: "owner6" }, hub);
    const { result } = (await closeRes.json()) as { result: { winnerId: string } };
    expect(result.winnerId).toBe("o1");
    // Closing twice would re-notify every member.
    expect(
      (await call(`/polls/${poll.id}/close`, { method: "POST", user: "owner6" }, hub)).status,
    ).toBe(409);
    const [row] = await db()
      .select()
      .from(schema.clubPolls)
      .where(eq(schema.clubPolls.id, poll.id));
    expect(row.isClosed).toBe(true);
    const closedNotif = await db()
      .select()
      .from(schema.notifications)
      .where(
        and(
          eq(schema.notifications.userId, "voter6"),
          eq(schema.notifications.title, "Poll closed"),
        ),
      );
    expect(closedNotif.map((n) => n.data)).toMatchObject([
      { clubId: club.id, pollId: poll.id, result: { winnerId: "o1" } },
    ]);
  });

  it("a new poll and a new meeting notify the other members with the club's id", async () => {
    await seedUser("owner7");
    await seedUser("member7");
    const club = await createClub("owner7");
    await call(`/reads/${club.id}/join`, { method: "POST", user: "member7" });
    await call(`/reads/${club.id}/polls`, {
      method: "POST",
      user: "owner7",
      body: {
        title: "Next read",
        options: [
          { id: "o1", label: "A" },
          { id: "o2", label: "B" },
        ],
      },
    });
    const meetingRes = await call(`/reads/${club.id}/meetings`, {
      method: "POST",
      user: "owner7",
      body: { title: "Discussion night", meetingDate: Date.now() + 86_400_000 },
    });
    expect(meetingRes.status).toBe(201);

    const rows = await db()
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, "member7"));
    expect(rows.map((r) => r.type).sort()).toEqual(["meeting_reminder", "poll", "seat_confirmed"]);
    for (const n of rows.filter((r) => r.type !== "seat_confirmed"))
      expect(n.data).toMatchObject({ clubId: club.id });
  });

  describe("the live socket", () => {
    // The real Durable Object: its 101 carries the socket.
    const hub = clubRoomHub(
      (env as unknown as { CLUB_ROOM: DurableObjectNamespace<ClubRoom> }).CLUB_ROOM,
    );
    const upgrade = (readId: string, user?: string) =>
      apiWith(hub).fetch(
        new Request(`https://test.local/reads/${readId}/live`, {
          headers: { ...(user && { "x-test-user": user }), Upgrade: "websocket" },
        }),
        env as never,
      );

    it("upgrades the leader through the API to the read's room", async () => {
      await seedUser("liveowner");
      const club = await createClub("liveowner");
      const res = await upgrade(club.id, "liveowner");
      expect(res.status).toBe(101);
      const ws = res.webSocket;
      if (!ws) throw new Error("the 101 has no socket");
      const first = new Promise<string>((done) =>
        ws.addEventListener("message", (e) => done(String(e.data))),
      );
      ws.accept();
      expect(JSON.parse(await first)).toEqual({ t: "presence", users: ["liveowner"] });
      ws.close();
    });

    it("is refused to anyone without a seat: signed out, never joined, asked but not approved, left, or banned", async () => {
      for (const id of ["liveowner", "stranger", "asked", "left", "banned"]) await seedUser(id);
      const { id } = await createClub("liveowner", { memberApproval: true });
      for (const user of ["asked", "left", "banned"])
        await call(`/reads/${id}/join`, { method: "POST", user });
      for (const user of ["left", "banned"])
        await call(`/reads/${id}/seats/${user}/approve`, { method: "POST", user: "liveowner" });
      await call(`/reads/${id}/seats/me`, { method: "DELETE", user: "left" });
      await call(`/reads/${id}/seats/banned/ban`, { method: "POST", user: "liveowner" });
      expect(
        await Promise.all(
          ["asked", "left", "banned"].map(async (u) => (await seatOf(id, u)).status),
        ),
      ).toEqual(["requested", "left", "banned"]);

      const signedOut = await upgrade(id);
      expect(signedOut.status).toBe(401);
      expect(signedOut.webSocket).toBeNull();
      for (const user of ["stranger", "asked", "left", "banned"]) {
        const res = await upgrade(id, user);
        expect(res.status, user).toBe(403);
        expect(res.webSocket, user).toBeNull();
      }
      // A read that does not exist is refused the same way.
      expect((await upgrade("no-such-read", "stranger")).status).toBe(403);
    });
  });

  it("a non-member cannot post, and a plain member cannot post an announcement", async () => {
    await seedUser("owner8");
    await seedUser("plain1");
    const { id } = await createClub("owner8");
    await call(`/reads/${id}/join`, { method: "POST", user: "plain1" });
    const thread = await call(`/reads/${id}/threads`, {
      method: "POST",
      user: "owner8",
      body: { title: "T" },
    });
    const { thread: t } = (await thread.json()) as { thread: { id: string } };
    await seedUser("outsider");
    // To someone without a seat the thread is not there at all.
    const outsiderPost = await call(`/threads/${t.id}/posts`, {
      method: "POST",
      user: "outsider",
      body: { content: "let me in" },
    });
    expect(outsiderPost.status).toBe(404);

    const announce = await call(`/reads/${id}/threads`, {
      method: "POST",
      user: "plain1",
      body: { title: "Everyone read this", type: "announcement" },
    });
    expect(announce.status).toBe(403);
  });

  it("deleting an account hands the club to the chosen member, keeps their posts, and a bad pick changes nothing", async () => {
    await seedUser("leaver");
    await seedUser("stayer");
    await seedUser("outsider2");
    const { id: clubId } = await createClub("leaver");
    await call(`/reads/${clubId}/join`, { method: "POST", user: "stayer" });
    const threadRes = await call(`/reads/${clubId}/threads`, {
      method: "POST",
      user: "stayer",
      body: { title: "Chapter one" },
    });
    const { thread } = (await threadRes.json()) as { thread: { id: string } };
    await call(`/threads/${thread.id}/posts`, {
      method: "POST",
      user: "stayer",
      body: { content: "I loved it" },
    });

    const plan = await call("/account/clubs", { user: "leaver" });
    const { clubs } = (await plan.json()) as {
      clubs: { clubId: string; candidates: { userId: string }[]; suggested: string }[];
    };
    expect(clubs).toHaveLength(1);
    expect(clubs[0].suggested).toBe("stayer");

    const bad = await call("/account", {
      method: "DELETE",
      user: "leaver",
      body: { successors: { [clubId]: "outsider2" } },
    });
    expect(bad.status).toBe(422);
    expect(await db().select().from(schema.user).where(eq(schema.user.id, "leaver"))).toHaveLength(
      1,
    );

    const ok = await call("/account", {
      method: "DELETE",
      user: "leaver",
      body: { successors: { [clubId]: "stayer" } },
    });
    expect(ok.status).toBe(204);
    const [club] = await db().select().from(schema.clubs).where(eq(schema.clubs.id, clubId));
    expect(club.creatorId).toBe("stayer");
    const [member] = await db()
      .select()
      .from(schema.clubMembers)
      .where(and(eq(schema.clubMembers.clubId, clubId), eq(schema.clubMembers.userId, "stayer")));
    expect(member.role).toBe("owner");
    expect(
      await db().select().from(schema.clubPosts).where(eq(schema.clubPosts.authorId, "stayer")),
    ).toHaveLength(1);
    const notes = await db()
      .select()
      .from(schema.notifications)
      .where(
        and(
          eq(schema.notifications.userId, "stayer"),
          eq(schema.notifications.type, "club_ownership"),
        ),
      );
    expect(notes).toHaveLength(1);
    expect(await db().select().from(schema.user).where(eq(schema.user.id, "leaver"))).toHaveLength(
      0,
    );
  });
});
