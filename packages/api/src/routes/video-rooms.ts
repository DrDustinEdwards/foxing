// A meeting's video room. Thin handlers: session, call core, where every rule is checked (core domain/video-rooms.ts) before the
// video service is asked for a token. `rooms` is null until the three REALTIMEKIT_ secrets are set, and then core refuses with 503.
// A report from inside a call is the existing POST /reports with targetType "video_call".
import { removeFromRoomInput, videoRooms } from "@foxing/core";
import { Hono } from "hono";
import { actorOf, parseJson, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const videoRoomRoutes = new Hono<Env>();

videoRoomRoutes.get("/meetings/:id/room", async (c) => {
  const session = requireSession(c);
  return c.json(await videoRooms.roomStatus(c.get("db"), session.id, c.req.param("id")));
});

// The host's join opens the room; anyone else's waits for that. The answer's token is the caller's alone and is never stored.
videoRoomRoutes.post("/meetings/:id/room/join", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  return c.json(await videoRooms.joinRoom(c.get("db"), c.get("rooms"), actor, c.req.param("id")));
});

videoRoomRoutes.post("/meetings/:id/room/close", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  await videoRooms.closeRoom(c.get("db"), c.get("rooms"), actor, c.req.param("id"));
  return c.json({ ok: true });
});

videoRoomRoutes.post("/meetings/:id/room/remove", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { userId } = await parseJson(c, removeFromRoomInput);
  await videoRooms.removeFromRoom(c.get("db"), c.get("rooms"), actor, c.req.param("id"), userId);
  return c.json({ ok: true });
});
