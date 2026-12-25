import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { schema } from "@foxing/core";
import { PING_FRAME, PONG_FRAME } from "@foxing/types";
import { eq } from "drizzle-orm";
import { type ClubRoom, clubRoomHub } from "../workers/club-room";
import { seedPeople, seedRelease } from "./read-fixture";
import { db } from "./test-api";

const ns = (env as unknown as { CLUB_ROOM: DurableObjectNamespace<ClubRoom> }).CLUB_ROOM;

// The ClubRoom must register the keepalive pair with the runtime so an idle room
// hibernates through pings. The runtime matches the request frame byte for byte, so
// the pair has to be the exact frame the browser hook sends.
describe("ClubRoom keepalive", () => {
  it("answers the client's exact ping frame with a runtime pong", async () => {
    const pair = await runInDurableObject(ns.getByName("club-keepalive"), (_room, state) =>
      state.getWebSocketAutoResponse(),
    );

    expect(pair).not.toBeNull();
    expect(pair?.request).toBe(PING_FRAME);
    expect(pair?.response).toBe(PONG_FRAME);
    expect(JSON.parse(PING_FRAME)).toEqual({ t: "ping" });
    expect(JSON.parse(PONG_FRAME)).toEqual({ t: "pong" });
  });

  it("closes the socket of a seat that ended, however it ended, and tells the others who is left", async () => {
    await seedPeople(["writer", "co", "ben"]);
    await seedRelease([{ userId: "ben" }]);
    const hub = clubRoomHub(ns);
    const join = async (uid: string) => {
      const res = await hub.connect(
        "read",
        uid,
        new Request("https://room/", { headers: { Upgrade: "websocket" } }),
      );
      const socket = res.webSocket!;
      const heard: string[] = [];
      const closed = new Promise<number>((done) =>
        socket.addEventListener("close", (e) => done(e.code)),
      );
      socket.addEventListener("message", (e) => {
        heard.push(String(e.data));
      });
      socket.accept();
      return { heard, closed };
    };
    const kept = await join("writer");
    const removed = await join("ben");
    await db().delete(schema.clubMembers).where(eq(schema.clubMembers.userId, "ben"));
    await hub.broadcast("read", { t: "note", chapterId: "c1" });
    expect(await removed.closed).toBe(1008);
    expect(removed.heard.join()).not.toContain("note");
    await vi.waitFor(() => expect(kept.heard.join()).toContain("note"));
    await db().delete(schema.clubs).where(eq(schema.clubs.id, "read"));
    await hub.broadcast("read", { t: "note", chapterId: "c1" });
    expect(await kept.closed).toBe(1008);
  });
});
