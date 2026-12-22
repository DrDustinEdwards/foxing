// Book clubs. Only what is the club's alone is here: its list, its page, making and closing one, and "Pick our next book". A club's
// seats, talk, polls and people are a read's own routes on the club's id (routes/reads.ts, routes/read-talk.ts).
import { CSV_CONTENT_TYPE, recordsCsv } from "@dustinedwards/site-runtime/csv";
import {
  bookClubsDomain,
  createBookClubInput,
  readsDomain,
  requireModerator,
  startClubReadInput,
  updateBookClubInput,
  views,
} from "@foxing/core";
import { Hono } from "hono";
import { errors } from "../error";
import { actorOf, parseJson, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";
import { affiliateOf, readBilling } from "./reads";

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
  const page = await views.bookClubPage(c.get("db"), c.req.param("idOrSlug"), viewerId, {
    code: c.req.query("code"),
    affiliate: affiliateOf(c),
  });
  if (!page) throw errors.notFound("Book club not found.");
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

// The leaders' two files: who is in the club, and what it has read. Neither holds an email.
bookClubRoutes.get("/clubs/:id/:file{(members|books)\\.csv}", async (c) => {
  const session = requireSession(c);
  const db = c.get("db");
  const id = c.req.param("id");
  await bookClubsDomain.requireBookClub(db, id);
  await requireModerator(db, id, session.id);
  const members = c.req.param("file") === "members.csv";
  const csv = members
    ? recordsCsv(await views.clubMembersFile(db, id), ["name", "username", "role", "joined"])
    : recordsCsv(await views.clubBooksFile(db, id), ["title", "author", "started", "status"]);
  return c.body(csv, 200, {
    "Content-Type": CSV_CONTENT_TYPE,
    "Content-Disposition": `attachment; filename="club-${members ? "members" : "books"}.csv"`,
    "Cache-Control": "private, no-store",
  });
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
