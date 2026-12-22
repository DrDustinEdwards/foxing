// Book clubs. Only what is the club's alone is here: its list, its page, making and closing one, and "Pick our next book". A club's
// seats, talk, polls and people are a read's own routes on the club's id (routes/reads.ts, routes/read-talk.ts).
import {
  bookClubsDomain,
  createBookClubInput,
  readsDomain,
  startClubReadInput,
  updateBookClubInput,
  views,
} from "@foxing/core";
import { Hono } from "hono";
import { errors } from "../error";
import { actorOf, parseJson, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";
import { readBilling } from "./reads";

export const bookClubRoutes = new Hono<Env>();

bookClubRoutes.get("/clubs", async (c) => {
  return c.json({ clubs: await views.listedBookClubs(c.get("db")) });
});

bookClubRoutes.get("/clubs/mine", async (c) => {
  const session = requireSession(c);
  return c.json({ clubs: await views.myBookClubs(c.get("db"), session.id) });
});

bookClubRoutes.get("/clubs/:idOrSlug", async (c) => {
  const viewerId = c.get("session")?.id ?? null;
  const page = await views.bookClubPage(
    c.get("db"),
    c.req.param("idOrSlug"),
    viewerId,
    c.req.query("code"),
  );
  if (!page) throw errors.notFound("Book club not found.");
  return c.json(page);
});

/** A book club's year, for its members. */
bookClubRoutes.get("/clubs/:idOrSlug/year/:year{[0-9]{4}}", async (c) => {
  const session = requireSession(c);
  const page = await views.clubYear(
    c.get("db"),
    session.id,
    c.req.param("idOrSlug"),
    Number(c.req.param("year")),
  );
  if (!page) throw errors.notFound("Book club not found.");
  return c.json(page);
});

/** A read's own copy of its book: everyone's shared notes as far as this reader has read. */
bookClubRoutes.get("/reads/:idOrSlug/keepsake", async (c) => {
  const session = requireSession(c);
  const page = await views.readKeepsake(c.get("db"), session.id, c.req.param("idOrSlug"));
  if (!page) throw errors.notFound("Read not found.");
  return c.json(page);
});

bookClubRoutes.post("/clubs", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, createBookClubInput);
  const club = await bookClubsDomain.createBookClub(c.get("db"), actor, input);
  return c.json({ club: await views.bookClubCard(c.get("db"), club) }, 201);
});

bookClubRoutes.patch("/clubs/:id", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { name, ...rest } = await parseJson(c, updateBookClubInput);
  const db = c.get("db");
  const id = c.req.param("id");
  await bookClubsDomain.requireBookClub(db, id);
  // A club's name and about are its row's title and about, changed under a read's own rule: the leader anything, a co-leader the about.
  const club = await readsDomain.updateRead(
    db,
    actor,
    id,
    { ...rest, ...(name !== undefined && { title: name }) },
    readBilling(c),
  );
  return c.json({ club: await views.bookClubCard(db, club) });
});

bookClubRoutes.delete("/clubs/:id", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  await bookClubsDomain.deleteBookClub(c.get("db"), actor, c.req.param("id"));
  return c.json({ ok: true });
});

bookClubRoutes.post("/clubs/:id/reads", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, startClubReadInput);
  const db = c.get("db");
  const read = await bookClubsDomain.startClubRead(db, actor, c.req.param("id"), input, {
    billing: readBilling(c),
    bucket: c.env.MEDIA,
  });
  return c.json({ read: await views.readInfo(db, read) }, 201);
});
