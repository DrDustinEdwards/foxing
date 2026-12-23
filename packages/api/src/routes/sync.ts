// Conflict resolution and scoping live in core (syncDomain); online-only data (clubs/social) is never syncable (the validator's resource enum enforces it).
import { syncDomain, syncPushInput } from "@foxing/core";
import { Hono } from "hono";
import { parseJson, requireSession, SYNC_BODY_MAX_BYTES } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";
import { tellRead } from "./read-talk";

export const syncRoutes = new Hono<Env>();

syncRoutes.post("/sync", rateLimit("sync"), async (c) => {
  const session = requireSession(c);
  const { ops } = await parseJson(c, syncPushInput, SYNC_BODY_MAX_BYTES);
  const results = await syncDomain.applySync(c.get("db"), session.id, ops, {
    screen: c.get("structuredCompanion"),
    bucket: c.env.MEDIA,
    noteChanged: (at) => tellRead(c, at.readId, { t: "note", chapterId: at.chapterId }),
  });
  return c.json({ results });
});

syncRoutes.get("/sync", async (c) => {
  const session = requireSession(c);
  const sinceRaw = c.req.query("since");
  const since = sinceRaw ? Number(sinceRaw) : 0;
  const pull = await syncDomain.pullSync(
    c.get("db"),
    session.id,
    Number.isFinite(since) ? since : 0,
  );
  return c.json(pull);
});
