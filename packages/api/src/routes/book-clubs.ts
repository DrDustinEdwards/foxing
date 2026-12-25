import { isAdminEmail } from "@dustinedwards/site-runtime/access";
// Book clubs. Only what is the club's alone is here: its list, its page, making and closing one, and "Pick our next book". A club's
// seats, talk, polls and people are a read's own routes on the club's id (routes/reads.ts, routes/read-talk.ts).
import { CSV_CONTENT_TYPE, recordsCsv } from "@dustinedwards/site-runtime/csv";
import {
  addWantedInput,
  bookClubsDomain,
  clubShelf,
  createBookClubInput,
  findQuery,
  readTogether,
  readTogetherInput,
  readsDomain,
  requireModerator,
  setHost,
  setHostInput,
  startClubReadInput,
  updateBookClubInput,
  views,
} from "@foxing/core";
import { Hono } from "hono";
import { z } from "zod";
import { errors } from "../error";
import { actorOf, parseJson, parseOptionalJson, requireOpen, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";
import { bookOf } from "./chapters";
import { pageOptions, readBilling, requirePriceOpen } from "./reads";

export const bookClubRoutes = new Hono<Env>();

bookClubRoutes.get("/clubs", async (c) => {
  const query = z.object(findQuery).parse(c.req.query());
  return c.json({ clubs: await views.listedBookClubs(c.get("db"), query) });
});

bookClubRoutes.get("/clubs/for-you", async (c) => {
  const session = requireSession(c);
  return c.json(await views.clubsForYou(c.get("db"), session.id));
});

bookClubRoutes.get("/clubs/mine", async (c) => {
  const session = requireSession(c);
  return c.json({ clubs: await views.myBookClubs(c.get("db"), session.id) });
});

bookClubRoutes.get("/clubs/closed", async (c) => {
  const session = requireSession(c);
  return c.json({ clubs: await views.closedBookClubs(c.get("db"), session.id) });
});

// A club its leader closed comes back as it was, for 30 days after.
bookClubRoutes.post("/clubs/:id/restore", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const db = c.get("db");
  const club = await bookClubsDomain.restoreBookClub(db, actor, c.req.param("id"));
  return c.json({ club: await views.bookClubCard(db, club) });
});

bookClubRoutes.get("/clubs/:idOrSlug", async (c) => {
  const viewerId = c.get("session")?.id ?? null;
  const page = await views.bookClubPage(c.get("db"), c.req.param("idOrSlug"), viewerId, {
    ...pageOptions(c),
    isAdmin: (email) => isAdminEmail(c.env, email),
  });
  if (!page) throw errors.notFound("Book club not found.");
  return c.json(page);
});

/** A book club's year, for its members; this year when none is named. */
bookClubRoutes.get("/clubs/:idOrSlug/year/:year{[0-9]{4}}?", async (c) => {
  const session = requireSession(c);
  const page = await views.clubYear(
    c.get("db"),
    session.id,
    c.req.param("idOrSlug"),
    Number(c.req.param("year")) || null,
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
  if (input.price) requireOpen(c, "money");
  const db = c.get("db");
  const club = await bookClubsDomain.createBookClub(db, actor, input, readBilling(c));
  return c.json({ club: await views.bookClubCard(db, club) }, 201);
});

bookClubRoutes.patch("/clubs/:id", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { name, goalBooks, memberCan, rules, welcome, joinQuestions, adultsOnly, genres, ...rest } =
    await parseJson(c, updateBookClubInput);
  const db = c.get("db");
  const id = c.req.param("id");
  if (rest.price) await requirePriceOpen(c, id);
  // What is the leader's alone goes first, so a co-leader who may not change it has not changed the rest either.
  await bookClubsDomain.updateOwn(db, actor, id, {
    adultsOnly,
    goalBooks,
    memberCan,
    rules,
    welcome,
    joinQuestions,
    genres,
  });
  // A club's name and about are its row's title and about, changed under a read's own rule: the leader anything, a co-leader the about.
  const patch = { ...rest, ...(name !== undefined && { title: name }) };
  if (Object.keys(patch).length > 0)
    await readsDomain.updateRead(db, actor, id, patch, readBilling(c));
  const club = await bookClubsDomain.requireBookClub(db, id);
  return c.json({ club: await views.bookClubCard(db, club) });
});

// The leaders' two files: who is in the club, and what it has read. Neither holds an email.
bookClubRoutes.get("/clubs/:id/:file{(members|books)\\.csv}", rateLimit("read"), async (c) => {
  const session = requireSession(c);
  const db = c.get("db");
  const id = c.req.param("id");
  const club = await bookClubsDomain.requireBookClub(db, id);
  await requireModerator(db, id, session.id);
  const members = c.req.param("file") === "members.csv";
  const csv = members
    ? recordsCsv(await views.clubMembersFile(db, club), ["name", "username", "role", "joined"])
    : recordsCsv(await views.clubBooksFile(db, club), ["title", "author", "started", "status"]);
  return c.body(csv, 200, {
    "Content-Type": CSV_CONTENT_TYPE,
    "Content-Disposition": `attachment; filename="club-${members ? "members" : "books"}.csv"`,
    "Cache-Control": "private, no-store",
  });
});

bookClubRoutes.delete("/clubs/:id", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  await bookClubsDomain.deleteBookClub(c.get("db"), actor, c.req.param("id"), readBilling(c));
  return c.json({ ok: true });
});

bookClubRoutes.post("/clubs/:id/reads", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, startClubReadInput);
  if (input.price) requireOpen(c, "money");
  const db = c.get("db");
  const read = await bookClubsDomain.startClubRead(db, actor, c.req.param("id"), input, {
    billing: readBilling(c),
    bucket: c.env.MEDIA,
  });
  return c.json({ read: await views.readInfo(db, read) }, 201);
});

// The club's shelf: the books it wants to read, books that fit its members, its record, its goal and what is coming up.
bookClubRoutes.get("/clubs/:id/shelf", async (c) => {
  const session = requireSession(c);
  return c.json(await clubShelf.clubShelf(c.get("db"), c.req.param("id"), session.id));
});

bookClubRoutes.post("/clubs/:id/want", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, addWantedInput);
  await clubShelf.addWanted(c.get("db"), actor, c.req.param("id"), input);
  return c.body(null, 204);
});

bookClubRoutes.delete("/clubs/:id/want/:bookId", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  await clubShelf.removeWanted(c.get("db"), actor, c.req.param("id"), c.req.param("bookId"));
  return c.body(null, 204);
});

// "Read together": the readers who started a book this week, and the one open read they share.
bookClubRoutes.get("/books/:id/together", async (c) => {
  const session = requireSession(c);
  return c.json(await views.readTogetherView(c.get("db"), (await bookOf(c)).id, session.id));
});

bookClubRoutes.post("/books/:id/together", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { timezone } = await parseJson(c, readTogetherInput);
  const read = await readTogether(c.get("db"), actor, await bookOf(c), timezone, {
    billing: readBilling(c),
    bucket: c.env.MEDIA,
  });
  return c.json({ id: read.id, slug: read.slug });
});

// A meeting's own page, and whose turn it is to host (core views/meeting-prep.ts, domain/meeting-host.ts). The meeting's other
// routes are in read-talk.ts.
bookClubRoutes.get("/meetings/:id/prep", async (c) => {
  const session = requireSession(c);
  const page = await views.meetingPrep(c.get("db"), session.id, c.req.param("id"));
  if (!page) throw errors.notFound("Meeting not found.");
  return c.json(page);
});

bookClubRoutes.post("/meetings/:id/host", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const db = c.get("db");
  const { userId } = await parseOptionalJson(c, setHostInput);
  const meeting = await setHost(db, actor, c.req.param("id"), userId);
  const [item] = await views.readMeetings(db, [meeting], actor.userId);
  return c.json({ meeting: item });
});
