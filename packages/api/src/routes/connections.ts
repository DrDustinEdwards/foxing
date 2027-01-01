import { connectionsDomain, startConnectionInput } from "@foxing/core";
import { Hono } from "hono";
import { errors } from "../error";
import { parseJson, requireFresh, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const connectionRoutes = new Hono<Env>();

connectionRoutes.post("/connections", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  if (!c.get("profile")) throw errors.forbidden("Complete your profile to connect an app.");
  await requireFresh(c, "connect an app");
  const { app } = await parseJson(c, startConnectionInput);
  return c.json(await connectionsDomain.startConnection(c.get("db"), session.id, app), 201);
});

// "current" is the one whose key asks.
connectionRoutes.delete("/connections/:id", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const id = c.get("connectionId") ?? c.req.param("id");
  await connectionsDomain.endConnection(c.get("db"), session.id, id);
  return c.json({ ok: true });
});
