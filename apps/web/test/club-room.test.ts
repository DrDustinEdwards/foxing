import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { PING_FRAME, PONG_FRAME } from "@foxing/types";
import type { ClubRoom } from "../workers/club-room";

// The ClubRoom must register the keepalive pair with the runtime so an idle room
// hibernates through pings. The runtime matches the request frame byte for byte, so
// the pair has to be the exact frame the browser hook sends.
describe("ClubRoom keepalive", () => {
  it("answers the client's exact ping frame with a runtime pong", async () => {
    const ns = (env as unknown as { CLUB_ROOM: DurableObjectNamespace<ClubRoom> }).CLUB_ROOM;
    const pair = await runInDurableObject(ns.getByName("club-keepalive"), (_room, state) =>
      state.getWebSocketAutoResponse(),
    );

    expect(pair).not.toBeNull();
    expect(pair?.request).toBe(PING_FRAME);
    expect(pair?.response).toBe(PONG_FRAME);
    expect(JSON.parse(PING_FRAME)).toEqual({ t: "ping" });
    expect(JSON.parse(PONG_FRAME)).toEqual({ t: "pong" });
  });

  it("closes a removed member's socket, keeps the others and tells them who is left", async () => {
    const ns = (env as unknown as { CLUB_ROOM: DurableObjectNamespace<ClubRoom> }).CLUB_ROOM;
    const room = ns.getByName("club-removal");
    const join = async (uid: string) => {
      const res = await room.fetch(`https://room/?uid=${uid}`, {
        headers: { Upgrade: "websocket" },
      });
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
    const kept = await join("ana");
    const removed = await join("ben");
    await room.disconnect("ben");
    expect(await removed.closed).toBe(1008);
    await room.broadcast({ t: "presence", users: ["marker"] });
    await vi.waitFor(() => expect(kept.heard.at(-1)).toContain("marker"));
    expect(JSON.parse(kept.heard.at(-2)!)).toEqual({ t: "presence", users: ["ana"] });
  });
});
