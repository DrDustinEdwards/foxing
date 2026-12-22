// Writers' pages. Only what is the page's alone is here: joining, paying, the members and the shared emails are a read's own routes on the
// page's id (routes/reads.ts), and a release's place on the page is under /releases (routes/releases.ts).
import {
  recommendInput,
  shareEmailInput,
  views,
  writerPageInput,
  writersDomain,
} from "@foxing/core";
import { Hono } from "hono";
import { errors } from "../error";
import { actorOf, parseJson, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";
import { readBilling } from "./reads";

export const writerRoutes = new Hono<Env>();

writerRoutes.get("/writers", async (c) =>
  c.json(await views.writersIndex(c.get("db"), c.get("session")?.id ?? null)),
);

writerRoutes.get("/writers/me", async (c) =>
  c.json(await views.myWriterPage(c.get("db"), requireSession(c).id)),
);

writerRoutes.put("/writers/me", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, writerPageInput);
  await writersDomain.savePage(c.get("db"), actor, input, readBilling(c));
  return c.json(await views.myWriterPage(c.get("db"), actor.userId));
});

writerRoutes.put("/writers/me/recommendations", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const { writerIds } = await parseJson(c, recommendInput);
  await writersDomain.setRecommendations(c.get("db"), session.id, writerIds);
  return c.json(await views.myWriterPage(c.get("db"), session.id));
});

writerRoutes.get("/writers/:username", async (c) => {
  const viewerId = c.get("session")?.id ?? null;
  const page = await views.writerPage(c.get("db"), c.req.param("username"), viewerId);
  if (!page) throw errors.notFound("Writer not found.");
  return c.json(page);
});

writerRoutes.patch("/follows/:userId", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const { shareEmail } = await parseJson(c, shareEmailInput);
  await writersDomain.shareFollowerEmail(
    c.get("db"),
    session.id,
    c.req.param("userId"),
    shareEmail,
  );
  return c.json({ ok: true });
});
