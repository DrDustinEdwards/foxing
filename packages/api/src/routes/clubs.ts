// What the club screens still read and write of a club itself and its talk; every seat move is routes/reads.ts. Thin handlers: guard the session, validate, call the core clubs domain (authorizes, commits to D1, emits), then the injected hub.
// D1 commits first, then the DO fans out; the DO never writes D1.
import { Hono } from "hono";
import {
  clubPollsMeetingsDomain,
  clubsDomain,
  clubsRepo,
  isActiveMember,
  createClubInput,
  createScheduleInput,
  updateClubInput,
  views,
} from "@foxing/core";
import { errors } from "../error";
import { actorOf, parseJson, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const clubRoutes = new Hono<Env>();

clubRoutes.get("/clubs", async (c) => {
  return c.json({ clubs: await views.publicClubs(c.get("db")) });
});

clubRoutes.get("/clubs/mine", async (c) => {
  const session = requireSession(c);
  return c.json({ clubs: await views.myClubs(c.get("db"), session.id) });
});

// Private clubs are visible only to active members; anyone else gets the same "not found" as a missing club.
clubRoutes.get("/clubs/:id", async (c) => {
  const page = await views.clubPage(c.get("db"), c.req.param("id"), c.get("session")?.id ?? null);
  if (!page) throw errors.notFound("Club not found.");
  return c.json(page);
});

clubRoutes.post("/clubs", rateLimit("write"), async (c) => {
  const { session } = actorOf(c);
  // Clubs are free: creating, joining, posting, polls, and inline passage comments are
  // all part of the free social product. Plus gates the AI companion, never clubs.
  const input = await parseJson(c, createClubInput);
  const club = await clubsDomain.createClub(c.get("db"), session.id, input);
  return c.json({ club }, 201);
});

clubRoutes.patch("/clubs/:id", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, updateClubInput);
  const club = await clubsDomain.updateClub(c.get("db"), actor, c.req.param("id"), input);
  return c.json({ club });
});

clubRoutes.delete("/clubs/:id", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  await clubsDomain.deleteClub(c.get("db"), actor, c.req.param("id"));
  return c.json({ ok: true });
});

clubRoutes.post("/clubs/:id/schedule", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, createScheduleInput);
  const entry = await clubPollsMeetingsDomain.addSchedule(
    c.get("db"),
    actor,
    c.req.param("id"),
    input,
  );
  return c.json({ entry }, 201);
});

clubRoutes.delete("/clubs/:id/schedule/:scheduleId", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  await clubPollsMeetingsDomain.removeSchedule(
    c.get("db"),
    actor,
    c.req.param("id"),
    c.req.param("scheduleId"),
  );
  return c.json({ ok: true });
});

// Membership is checked BEFORE the upgrade, so a non-member never gets a socket into
// the ClubRoom. The hub forwards the upgrade to the club's own Durable Object; every
// broadcast is scoped to that one club's sockets by construction (one DO per club).
clubRoutes.get("/clubs/:id/live", async (c) => {
  const session = requireSession(c);
  const clubId = c.req.param("id");
  const membership = await clubsRepo.getMembership(c.get("db"), clubId, session.id);
  if (!membership || !isActiveMember(membership.status)) {
    throw errors.forbidden("Join this club to connect to its live room.");
  }
  return c.get("hub").connect(clubId, session.id, c.req.raw);
});
