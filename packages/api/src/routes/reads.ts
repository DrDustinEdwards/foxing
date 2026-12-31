// Reads and seats (the shapes are in @foxing/types, reads.ts). Thin handlers: guard the session, validate, call the core domain (it authorizes,
// commits to D1 and emits), answer in the wire shape. A seat that ends hears nothing more live: the room asks who still has one as it sends.
import { CSV_CONTENT_TYPE, recordsCsv } from "@dustinedwards/site-runtime/csv";
import {
  banMemberInput,
  clubsRepo,
  createReadInput,
  findQuery,
  handOverReadInput,
  joinReadInput,
  muteMemberInput,
  nextReadInput,
  seatBilling,
  pauseReadInput,
  readsDomain,
  requireActive,
  requireLeader,
  requireRead,
  requireModerator,
  seatsDomain,
  setScheduleInput,
  inviteInput,
  invites,
  setSeatRoleInput,
  shareRating,
  shareRatingInput,
  socialDomain,
  updateReadChapterInput,
  updateReadInput,
  views,
  readGate,
} from "@foxing/core";
import { isAdminEmail } from "@dustinedwards/site-runtime/access";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import { AppError, errors } from "../error";
import {
  actorOf,
  parseJson,
  parseOptionalJson,
  queryText,
  requireOpen,
  requireSession,
} from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";
import { audit } from "./admin-shared";
import { money } from "./billing";
import { tellRead } from "./read-talk";

export const readRoutes = new Hono<Env>();

/** The payment moves a read or seat change sets off. */
export const readBilling = (c: Context<Env>) =>
  seatBilling(money(c), (email) => isAdminEmail(c.env, email));

/** A read's or a club's price is asked for: only one that has a price already may take one while money is not open. */
export const requirePriceOpen = async (c: Context<Env>, id: string) =>
  requireOpen(c, "money", (await clubsRepo.getClubById(c.get("db"), id))?.priceCents);

const affiliateOf = (c: Context<Env>) => ({
  bookshopId: c.env.BOOKSHOP_AFFILIATE_ID || null,
  amazonTag: c.env.AMAZON_ASSOC_TAG || null,
});

/** What a read's or a club's page is asked with: the invite code in the address, and where its book links go. */
export const pageOptions = (c: Context<Env>) => ({
  code: queryText(c, "code"),
  affiliate: affiliateOf(c),
});

const readOf = async (c: Context<Env>, read: clubsRepo.Club) => ({
  read: await views.readInfo(c.get("db"), read, affiliateOf(c)),
});

const readsQuery = z.object({
  ...findQuery,
  state: z.enum(["open", "running", "finished"]).optional(),
  bookId: z.string().max(200).optional(),
  freeOnly: z.enum(["true", "1"]).optional(),
  cursor: z.string().max(200).optional(),
});

readRoutes.get("/reads", async (c) => {
  const { freeOnly, ...query } = readsQuery.parse(c.req.query());
  return c.json(await views.listedReads(c.get("db"), { ...query, freeOnly: !!freeOnly }));
});

readRoutes.get("/reads/for-you", async (c) => {
  const session = requireSession(c);
  return c.json(await views.readsForYou(c.get("db"), session.id));
});

readRoutes.get("/reads/mine", async (c) => {
  const session = requireSession(c);
  return c.json({ reads: await views.myReads(c.get("db"), session.id) });
});

readRoutes.get("/reads/:idOrSlug", async (c) => {
  const viewerId = c.get("session")?.id ?? null;
  const page = await views.readPage(c.get("db"), c.req.param("idOrSlug"), viewerId, {
    ...pageOptions(c),
    billing: readBilling(c),
  });
  if (!page) throw errors.notFound("Read not found.");
  return c.json(page);
});

readRoutes.post("/reads", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, createReadInput);
  if (input.price) requireOpen(c, "money");
  return c.json(await readOf(c, await readsDomain.createRead(c.get("db"), actor, input)), 201);
});

readRoutes.patch("/reads/:id", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, updateReadInput);
  const id = c.req.param("id");
  if (input.price) await requirePriceOpen(c, id);
  const read = await readsDomain.updateRead(c.get("db"), actor, id, input, readBilling(c));
  return c.json(await readOf(c, read));
});

readRoutes.delete("/reads/:id", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  await readsDomain.deleteRead(c.get("db"), actor, c.req.param("id"));
  return c.json({ ok: true });
});

readRoutes.post("/reads/:id/publish", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const id = c.req.param("id");
  const draft = await requireLeader(c.get("db"), id, actor.userId);
  if (draft.priceCents) requireOpen(c, "money", draft.publishedAt);
  const read = await readsDomain.publishRead(c.get("db"), actor, id, readBilling(c));
  return c.json(await readOf(c, read));
});

readRoutes.post("/reads/:id/finish", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const read = await readsDomain.finishRead(c.get("db"), actor, c.req.param("id"), readBilling(c));
  return c.json(await readOf(c, read));
});

readRoutes.post("/reads/:id/reopen", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const read = await readsDomain.reopenRead(c.get("db"), actor, c.req.param("id"));
  return c.json(await readOf(c, read));
});

const refundsQuery = z.union([
  z.object({ why: z.enum(["canceled", "finished"]) }),
  z.object({ why: z.literal("removed"), userId: z.string().max(200) }),
]);

/** What a leader is told before they end the read or remove someone: who may do it may ask. */
readRoutes.get("/reads/:id/refunds", async (c) => {
  const { id: leaderId } = requireSession(c);
  const id = c.req.param("id");
  const query = refundsQuery.parse(c.req.query());
  if (query.why !== "removed") {
    await requireLeader(c.get("db"), id, leaderId);
    return c.json(await readBilling(c).refundsDue(id, query.why));
  }
  await requireModerator(c.get("db"), id, leaderId);
  return c.json(await readBilling(c).refundsDue(id, "removed", query.userId));
});

readRoutes.post("/reads/:id/cancel", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const id = c.req.param("id");
  await requireRead(c.get("db"), id);
  const { read, refunds } = await readsDomain.cancelRead(c.get("db"), actor, id, readBilling(c));
  return c.json({ ...(await readOf(c, read)), refunds });
});

/** The read's chapters as the caller, who has a seat, sees them. */
async function chaptersOf(c: Context<Env>, userId: string) {
  const db = c.get("db");
  const id = c.req.param("id") ?? "";
  const [read, seat, gate] = await Promise.all([
    clubsRepo.getClubById(db, id),
    requireActive(db, id, userId),
    readGate(db, userId, id),
  ]);
  if (!read || !gate) throw errors.notFound("Read not found.");
  return views.readChapterItems(db, read, seat, gate);
}

readRoutes.post("/reads/:id/pause", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { days } = await parseJson(c, pauseReadInput);
  await readsDomain.pauseRead(c.get("db"), actor, c.req.param("id"), days);
  return c.json({ chapters: await chaptersOf(c, actor.userId) });
});

readRoutes.post("/reads/:id/hand-over", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { userId } = await parseJson(c, handOverReadInput);
  const read = await readsDomain.handOverRead(
    c.get("db"),
    actor,
    c.req.param("id"),
    userId,
    readBilling(c),
  );
  return c.json(await readOf(c, read));
});

readRoutes.post("/reads/:id/next", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, nextReadInput);
  const read = await readsDomain.startNextRead(c.get("db"), actor, c.req.param("id"), input);
  return c.json(await readOf(c, read), 201);
});

readRoutes.post("/reads/:id/invite-code", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const joinCode = await readsDomain.rotateInviteCode(c.get("db"), actor, c.req.param("id"));
  return c.json({ joinCode });
});

readRoutes.put("/reads/:id/schedule", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, setScheduleInput);
  await readsDomain.setSchedule(c.get("db"), actor, c.req.param("id"), input);
  return c.json({ chapters: await chaptersOf(c, actor.userId) });
});

readRoutes.patch("/reads/:id/chapters/:chapterId", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, updateReadChapterInput);
  const chapterId = c.req.param("chapterId");
  await readsDomain.updateReadChapter(c.get("db"), actor, c.req.param("id"), chapterId, input);
  const [chapters, rows] = await Promise.all([
    chaptersOf(c, actor.userId),
    views.readIntros(c.get("db"), c.req.param("id")),
  ]);
  return c.json({
    chapter: chapters.find((ch) => ch.chapterId === chapterId),
    intro: rows.get(chapterId) ?? null,
  });
});

// Seats and join links

const joined = async (c: Context<Env>, read: clubsRepo.Club, seat: clubsRepo.ClubMember) =>
  c.json(
    {
      read: { id: read.id, slug: read.slug, title: read.name },
      seat: await views.mySeat(c.get("db"), seat),
    },
    201,
  );

// The people leading invite by username. The answer names who was invited and who was passed over, never why.
readRoutes.post("/reads/:id/invites", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { usernames } = await parseJson(c, inviteInput);
  return c.json(await invites.inviteByUsername(c.get("db"), actor, c.req.param("id"), usernames));
});

// What joining asks: the rules to agree to and the leader's questions; with a seat, the welcome.
readRoutes.get("/reads/:id/joining", async (c) => {
  const session = requireSession(c);
  return c.json(
    await seatsDomain.joinAsks(c.get("db"), c.req.param("id"), session.id, queryText(c, "code")),
  );
});

readRoutes.post("/reads/:id/join", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseOptionalJson(c, joinReadInput);
  const seat = await seatsDomain.joinRead(c.get("db"), actor, c.req.param("id"), input);
  const read = await clubsRepo.getClubById(c.get("db"), seat.clubId);
  if (!read) throw errors.notFound("Read not found.");
  return joined(c, read, seat);
});

async function readByCode(c: Context<Env>) {
  const read = await clubsRepo.getClubByJoinCode(c.get("db"), c.req.param("code") ?? "");
  if (!read?.publishedAt) throw errors.notFound("This invite link is no longer valid.");
  return read;
}

readRoutes.get("/join/:code", async (c) => {
  return c.json(await views.joinPreview(c.get("db"), await readByCode(c), affiliateOf(c)));
});

readRoutes.post("/join/:code", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseOptionalJson(c, joinReadInput);
  const { read, seat } = await seatsDomain.joinByCode(
    c.get("db"),
    actor,
    c.req.param("code"),
    input,
  );
  return c.json(
    {
      read: { id: read.id, slug: read.slug, title: read.name },
      seat: await views.mySeat(c.get("db"), seat),
    },
    201,
  );
});

readRoutes.patch("/reads/:id/seats/me", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, joinReadInput);
  const seat = await seatsDomain.updateSeat(c.get("db"), actor, c.req.param("id"), input);
  return c.json({ seat: await views.mySeat(c.get("db"), seat) });
});

readRoutes.delete("/reads/:id/seats/me", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  // `?keepWriting=0`: the person's posts there are taken down and their shared notes made private as they go.
  await seatsDomain.leaveRead(
    c.get("db"),
    actor,
    c.req.param("id"),
    readBilling(c),
    c.req.query("keepWriting") !== "0",
  );
  return c.json({ ok: true });
});

readRoutes.get("/reads/:id/people", async (c) => {
  const session = requireSession(c);
  const seat = await requireActive(c.get("db"), c.req.param("id"), session.id);
  // Who else pays a writer is the writer's to know, and no other member's.
  const read = await clubsRepo.getClubById(c.get("db"), seat.clubId);
  if (!read || (read.isWriter && read.creatorId !== session.id))
    throw errors.notFound("Read not found.");
  const query = z
    .object({ status: z.string().max(20).optional(), cursor: z.string().max(200).optional() })
    .parse(c.req.query());
  return c.json(await views.readPeople(c.get("db"), read, seat, query));
});

// The ratings readers chose to share with the read. `show` opens them to a reader who has not finished the book.
readRoutes.get("/reads/:id/ratings", async (c) => {
  const session = requireSession(c);
  const db = c.get("db");
  const seat = await requireActive(db, c.req.param("id"), session.id);
  const read = await clubsRepo.getClubById(db, seat.clubId);
  if (!read) throw errors.notFound("Read not found.");
  return c.json(await views.readRatings(db, read, session.id, c.req.query("show") === "1"));
});

readRoutes.put("/reads/:id/rating", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const input = await parseJson(c, shareRatingInput);
  await shareRating(c.get("db"), actor, c.req.param("id"), input);
  return c.body(null, 204);
});

/** A seat action on :userId, answered with the person as the leaders see them. */
const person = async (c: Context<Env>, seat: clubsRepo.ClubMember) =>
  c.json({ person: await views.readPerson(c.get("db"), seat) });

readRoutes.post("/reads/:id/seats/:userId/approve", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { id, userId } = c.req.param();
  return person(c, await seatsDomain.approveSeat(c.get("db"), actor, id, userId));
});

readRoutes.post("/reads/:id/seats/:userId/decline", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { id, userId } = c.req.param();
  await seatsDomain.declineSeat(c.get("db"), actor, id, userId);
  return c.json({ ok: true });
});

readRoutes.post("/reads/:id/seats/:userId/ban", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { id, userId } = c.req.param();
  const { reason } = await parseOptionalJson(c, banMemberInput);
  return person(
    c,
    await seatsDomain.banSeat(c.get("db"), actor, id, userId, reason, readBilling(c)),
  );
});

readRoutes.post("/reads/:id/seats/:userId/unban", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { id, userId } = c.req.param();
  return person(c, await seatsDomain.unbanSeat(c.get("db"), actor, id, userId));
});

readRoutes.post("/reads/:id/seats/:userId/mute", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { id, userId } = c.req.param();
  const { minutes } = await parseJson(c, muteMemberInput);
  return person(c, await seatsDomain.muteSeat(c.get("db"), actor, id, userId, minutes, Date.now()));
});

readRoutes.post("/reads/:id/seats/:userId/role", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { id, userId } = c.req.param();
  const { role } = await parseJson(c, setSeatRoleInput);
  return person(c, await seatsDomain.setSeatRole(c.get("db"), actor, id, userId, role));
});

// Reports on what readers wrote in the read, for its leader and co-leaders; who reported is never said.
readRoutes.get("/reads/:id/reports", async (c) => {
  const session = requireSession(c);
  await requireModerator(c.get("db"), c.req.param("id"), session.id);
  return c.json(await views.readReports(c.get("db"), c.req.param("id"), queryText(c, "cursor")));
});

readRoutes.post("/reads/:id/reports/:reportId", rateLimit("write"), async (c) => {
  const { actor } = actorOf(c);
  const { id, reportId } = c.req.param();
  const { action } = await parseJson(c, z.object({ action: z.enum(["remove", "dismiss"]) }));
  const live = await socialDomain.closeReadReport(c.get("db"), actor, id, reportId, action);
  if (live) await tellRead(c, id, live);
  return c.json({ ok: true });
});

// The addresses of current seats whose reader ticked the box: the leader's alone, never a co-leader's.
async function emailsOf(c: Context<Env>, action: "read.emails.read" | "read.emails.export") {
  const session = requireSession(c);
  const readId = c.req.param("id") ?? "";
  await requireLeader(c.get("db"), readId, session.id);
  const { emails } = await views.readEmails(c.get("db"), readId, session.id);
  // Addresses leave only with a record that they did.
  if ("audited" in (await audit(c, action, { readId, count: emails.length })))
    throw new AppError(503, "audit_unavailable", "That could not be recorded. Try again.");
  return emails;
}

readRoutes.get("/reads/:id/emails", rateLimit("read"), async (c) =>
  c.json({ emails: await emailsOf(c, "read.emails.read") }),
);

readRoutes.post("/reads/:id/emails/export", rateLimit("write"), async (c) => {
  const readId = c.req.param("id");
  const emails = await emailsOf(c, "read.emails.export");
  const rows = emails.map((e) => ({
    name: e.name,
    email: e.email,
    shared: new Date(e.sharedAt).toISOString(),
    joined: e.joinedAt ? new Date(e.joinedAt).toISOString() : "",
  }));
  return c.body(recordsCsv(rows, ["name", "email", "shared", "joined"]), 200, {
    "Content-Type": CSV_CONTENT_TYPE,
    "Content-Disposition": `attachment; filename="read-${readId}-emails.csv"`,
    "Cache-Control": "private, no-store",
  });
});
