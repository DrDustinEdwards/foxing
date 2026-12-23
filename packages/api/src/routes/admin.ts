// Admin surface, for a signed-in admin or the admin MCP Worker (operator bearer, middleware/operator.ts): both pass
// requireAdmin (admin-shared.ts), every mutation writes an admin_audit_log entry, and suspending, changing a tier (admin-roles.ts),
// deleting a reader or a club, and writing to every reader are preview then perform. Who is an admin is the ADMIN_EMAIL and CO_OWNER_EMAILS setting alone.
import { sha256Hex } from "@dustinedwards/site-runtime/encoding";
import { notFoundReport } from "@dustinedwards/site-runtime/not-found";
import {
  adminRepo,
  CATALOG_CHECK_NAMES,
  catalogRepo,
  clubsRepo,
  deleteAccount,
  releasesDomain,
  writersDomain,
  uploadFilesOf,
  messagesDomain,
  safetyRepo,
  videoRooms,
  webUrl,
  ordersDomain,
  COVER_ORIGIN,
} from "@foxing/core";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import { errors } from "../error";
import { parseJson, parseOptionalJson } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";
import {
  audit,
  confirmToken,
  previewOrPerform,
  requireAdmin,
  requireNotAdmin,
} from "./admin-shared";
import { money } from "./billing";
import { readBilling } from "./reads";

export const adminRoutes = new Hono<Env>();

const onOff = z.object({ on: z.boolean() });
const confirmOnly = z.object({ confirm: confirmToken });

const MAX_PAGE = 50;

const pageQuery = z.object({
  q: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

function validatedQuery<S extends z.ZodTypeAny>(c: Context<Env>, schema: S): z.infer<S> {
  const result = schema.safeParse(c.req.query());
  if (!result.success) throw result.error;
  return result.data;
}

// Ask for one row past the page to learn whether another page exists.
async function page<T>(
  query: { limit: number; offset: number },
  fetch: (limit: number, offset: number) => Promise<T[]> | T[],
) {
  const rows = await fetch(query.limit + 1, query.offset);
  const hasMore = rows.length > query.limit;
  return {
    items: rows.slice(0, query.limit),
    has_more: hasMore,
    next_offset: hasMore ? query.offset + query.limit : null,
  };
}

adminRoutes.get("/admin/stats", async (c) => {
  requireAdmin(c);
  return c.json(await adminRepo.getAdminStats(c.get("db")));
});

adminRoutes.get("/admin/users", async (c) => {
  requireAdmin(c);
  const query = validatedQuery(c, pageQuery);
  return c.json(
    await page(query, (limit, offset) =>
      adminRepo.listUsers(c.get("db"), { q: query.q, limit, offset, admins: c.env }),
    ),
  );
});

adminRoutes.get("/admin/users/:id", async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  const db = c.get("db");
  const user = await adminRepo.getUserDetail(db, id, c.env);
  if (!user) throw errors.notFound("No user with that id.");
  return c.json({ user, activity: await adminRepo.getUserActivityStats(db, id) });
});

adminRoutes.get("/admin/books", async (c) => {
  requireAdmin(c);
  const query = validatedQuery(c, pageQuery);
  return c.json(
    await page(query, (limit, offset) =>
      adminRepo.listBooksAdmin(c.get("db"), { q: query.q, limit, offset }),
    ),
  );
});

adminRoutes.get("/admin/clubs", async (c) => {
  requireAdmin(c);
  const query = validatedQuery(c, pageQuery);
  return c.json(
    await page(query, (limit, offset) =>
      adminRepo.listClubsAdmin(c.get("db"), { q: query.q, limit, offset }),
    ),
  );
});

adminRoutes.get("/admin/reports", async (c) => {
  requireAdmin(c);
  const query = validatedQuery(c, pageQuery.omit({ q: true }));
  return c.json(
    await page(query, (limit, offset) => safetyRepo.listOpenReports(c.get("db"), limit, offset)),
  );
});

// The picture of a reported post, for the admin, whatever club it is in. Never cached: it may have to be gone tomorrow.
adminRoutes.get("/admin/reports/:id/photo", async (c) => {
  requireAdmin(c);
  const key = await safetyRepo.reportPhotoKey(c.get("db"), c.req.param("id"));
  const photo = key && c.env.MEDIA ? await c.env.MEDIA.get(key) : null;
  if (!photo) throw errors.notFound("Picture not found.");
  return new Response(photo.body, {
    headers: {
      "Content-Type": photo.httpMetadata?.contentType ?? "application/octet-stream",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

adminRoutes.get("/admin/botm", async (c) => {
  requireAdmin(c);
  const query = validatedQuery(c, pageQuery.omit({ q: true }));
  return c.json(
    await page(query, (limit, offset) => adminRepo.listBotmAdmin(c.get("db"), { limit, offset })),
  );
});

adminRoutes.get("/admin/botm/:id", async (c) => {
  requireAdmin(c);
  const botm = await adminRepo.getBotm(c.get("db"), c.req.param("id"));
  if (!botm) throw errors.notFound("No Book of the Month entry with that id.");
  return c.json(botm);
});

adminRoutes.get("/admin/pick-clubs", async (c) => {
  requireAdmin(c);
  return c.json({ items: await adminRepo.listPickClubsAdmin(c.get("db")) });
});

adminRoutes.get("/admin/picks", async (c) => {
  requireAdmin(c);
  const { club_id, ...query } = validatedQuery(
    c,
    pageQuery.omit({ q: true }).extend({ club_id: z.string().min(1).max(100).optional() }),
  );
  return c.json(
    await page(query, (limit, offset) =>
      adminRepo.listPicksAdmin(c.get("db"), club_id, { limit, offset }),
    ),
  );
});

adminRoutes.get("/admin/audit-log", async (c) => {
  requireAdmin(c);
  const query = validatedQuery(c, pageQuery.omit({ q: true }));
  return c.json(
    await page(query, (limit, offset) => adminRepo.listAuditLog(c.get("db"), limit, offset)),
  );
});

// The 404s the Worker counts per path and referring host (workers/app.ts countNotFound, pruned nightly by the
// prune-404 job), site-runtime's report: most-hit first, scanner probes left out unless asked for.
adminRoutes.get("/admin/not-found", async (c) => {
  requireAdmin(c);
  const query = validatedQuery(
    c,
    z.object({
      days: z.coerce.number().int().min(1).max(90).default(30),
      limit: z.coerce.number().int().min(1).max(MAX_PAGE).default(20),
      include_probes: z.enum(["true", "false"]).default("false"),
    }),
  );
  const items = await notFoundReport(c.env.DB, {
    days: query.days,
    limit: query.limit,
    includeProbes: query.include_probes === "true",
  });
  return c.json({ days: query.days, items });
});

adminRoutes.get("/admin/catalog-health", async (c) => {
  requireAdmin(c);
  const query = validatedQuery(
    c,
    pageQuery.omit({ q: true }).extend({ check: z.enum(CATALOG_CHECK_NAMES).optional() }),
  );
  const health = await adminRepo.getCatalogHealth(c.get("db"), {
    coverOrigin: COVER_ORIGIN,
    only: query.check,
  });
  const { findings, ...rest } = health;
  return c.json({
    ...rest,
    ...(await page(query, (limit, offset) => findings.slice(offset, offset + limit))),
  });
});

const noticeInput = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().max(2000).nullable().optional(),
});

adminRoutes.post("/admin/users/:id/notify", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  const input = await parseJson(c, noticeInput);
  found((await adminRepo.sendNotice(c.get("db"), { type: "system", ...input }, id)) > 0);
  await audit(c, "user.notify", { id, title: input.title });
  return c.json({ ok: true });
});

adminRoutes.delete("/admin/users/:id", rateLimit("write"), async (c) => {
  const admin = requireAdmin(c);
  const id = c.req.param("id");
  const target = await requireNotAdmin(c, admin, id);
  const { MEDIA } = c.env;
  if (!MEDIA) throw errors.serviceUnavailable("Book storage is not set up.");
  const { username, displayName } = target;
  return previewOrPerform(c, (await parseOptionalJson(c, confirmOnly)).confirm, {
    kind: "delete-user",
    from: "account",
    to: "deleted",
    target: { id, username, displayName },
    summary: `The account @${username} and all of its data are erased. This cannot be undone.`,
    auditAction: "user.delete",
    async apply() {
      // Nothing may go on charging a card whose owner is gone.
      await ordersDomain.endBuyerBilling(money(c), id);
      const removeFiles = await uploadFilesOf(c.get("db"), MEDIA, id);
      await deleteAccount(c.get("db"), id, {}, readBilling(c));
      await removeFiles();
      return { id };
    },
  });
});

const bookMetaInput = z.object({
  title: z.string().min(1).max(500).optional(),
  author: z.string().min(1).max(500).optional(),
  description: z.string().max(20000).nullable().optional(),
  publicationYear: z.number().int().nullable().optional(),
  publisher: z.string().max(500).nullable().optional(),
  // Genre slugs from Foxing's fixed list only, so a raw subject heading never becomes a reader's genre.
  subjects: z.array(z.enum(catalogRepo.GENRE_SLUGS)).nullable().optional(),
});

/** An edit that names no field changes nothing, so it is refused, not reported as saved. */
const somethingIn = <S extends z.ZodType<object>>(schema: S) =>
  schema.refine((patch) => Object.values(patch).some((v) => v !== undefined), "Nothing to change.");

function found(changed: boolean) {
  if (!changed) throw errors.notFound("Nothing with that id.");
}

adminRoutes.patch("/admin/books/:id", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  const patch = await parseJson(c, somethingIn(bookMetaInput));
  found(await adminRepo.updateBookAdmin(c.get("db"), id, patch));
  await audit(c, "book.update", { id, fields: Object.keys(patch) });
  return c.json({ ok: true });
});

adminRoutes.post("/admin/books/:id/staff-pick", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  const { on, note } = await parseJson(
    c,
    z.object({ on: z.boolean(), note: z.string().max(500).nullable().optional() }),
  );
  found(await adminRepo.setBookStaffPick(c.get("db"), id, on, note));
  await audit(c, on ? "book.feature" : "book.unfeature", { id });
  return c.json({ ok: true });
});

const botmInput = z.object({
  bookId: z.string().nullable().optional(),
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
  category: z.string().max(200).nullable().optional(),
  curatorNote: z.string().max(5000).nullable().optional(),
  amazonUrl: webUrl(1000).nullable().optional(),
  bookshopUrl: webUrl(1000).nullable().optional(),
  isPublished: z.boolean().optional(),
});

async function realBook(c: Context<Env>, bookId: string | null | undefined) {
  if (bookId && !(await catalogRepo.getBookById(c.get("db"), bookId, null)))
    throw errors.notFound("No book with that id.");
}

const monthTaken = () => errors.conflict("That month already has a pick.");

adminRoutes.post("/admin/botm", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const input = await parseJson(c, botmInput);
  await realBook(c, input.bookId);
  const id = await adminRepo.createBotm(c.get("db"), input);
  if (!id) throw monthTaken();
  await audit(c, "botm.create", { id, year: input.year, month: input.month });
  return c.json({ id }, 201);
});

adminRoutes.patch("/admin/botm/:id", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  const input = await parseJson(c, somethingIn(botmInput.partial()));
  await realBook(c, input.bookId);
  const row = await adminRepo.getBotm(c.get("db"), id);
  if (!row) throw errors.notFound("Nothing with that id.");
  const taken = await adminRepo.botmIn(c.get("db"), { ...row, ...input });
  if (taken && taken !== id) throw monthTaken();
  found(await adminRepo.updateBotm(c.get("db"), id, input));
  await audit(c, "botm.update", { id });
  return c.json({ ok: true });
});

adminRoutes.post("/admin/botm/:id/publish", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  const { on } = await parseJson(c, onOff);
  found(await adminRepo.setBotmPublished(c.get("db"), id, on));
  await audit(c, on ? "botm.publish" : "botm.unpublish", { id });
  return c.json({ ok: true });
});

adminRoutes.delete("/admin/botm/:id", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  found(await adminRepo.deleteBotm(c.get("db"), id));
  await audit(c, "botm.delete", { id });
  return c.json({ ok: true });
});

adminRoutes.post("/admin/picks/:id/publish", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  const { on } = await parseJson(c, onOff);
  found(await adminRepo.setPickPublished(c.get("db"), id, on));
  await audit(c, on ? "pick.publish" : "pick.unpublish", { id });
  return c.json({ ok: true });
});

adminRoutes.patch("/admin/picks/:id", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  const patch = await parseJson(
    c,
    somethingIn(
      z.object({
        notes: z.string().max(5000).nullable().optional(),
        curatorQuote: z.string().max(2000).nullable().optional(),
        category: z.string().max(200).nullable().optional(),
      }),
    ),
  );
  found(await adminRepo.updatePick(c.get("db"), id, patch));
  await audit(c, "pick.update", { id });
  return c.json({ ok: true });
});

adminRoutes.post("/admin/clubs/:id/verify", rateLimit("write"), async (c) => {
  const admin = requireAdmin(c);
  const id = c.req.param("id");
  const { on } = await parseJson(c, onOff);
  found(await adminRepo.setClubVerified(c.get("db"), id, on, admin.id));
  await audit(c, on ? "club.verify" : "club.unverify", { id });
  return c.json({ ok: true });
});

// `sent` is a report the admin has made to NCMEC's CyberTipline, with the number it gave.
const answerReport = z.discriminatedUnion("status", [
  z.object({ status: z.enum(["actioned", "dismissed"]) }),
  z.object({ status: z.literal("sent"), reference: z.string().trim().min(1).max(60) }),
]);

adminRoutes.post("/admin/reports/:id", rateLimit("write"), async (c) => {
  const admin = requireAdmin(c);
  const id = c.req.param("id");
  const answer = await parseJson(c, answerReport);
  const { status } = answer;
  if (answer.status === "sent") {
    found(await safetyRepo.sentReport(c.get("db"), id, answer.reference, admin.id));
  } else {
    const closed = await safetyRepo.closeReport(c.get("db"), id, answer.status, admin.id);
    found(!!closed);
    // A message let through reaches its reader only now, so now is when they are told.
    if (closed?.released?.targetType === "message")
      await messagesDomain.tellReleased(c.get("db"), closed.released.targetId);
  }
  // A report from a video call, upheld: the person reported loses video everywhere.
  if (status !== "dismissed") await videoRooms.removeFromVideo(c.get("db"), c.get("rooms"), id);
  await audit(c, `report.${status}`, { id });
  return c.json({ ok: true });
});

// Closes a release's files to everyone at once: a rights complaint, or text that breaks the terms.
adminRoutes.post("/admin/releases/:id/withdraw", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  const { reason } = await parseOptionalJson(
    c,
    z.object({ reason: z.string().max(500).optional() }),
  );
  found(await releasesDomain.withdrawReleaseAsAdmin(c.get("db"), id));
  await audit(c, "release.withdraw", { id, reason });
  return c.json({ ok: true });
});

// Closes the whole page of this release's writer: memberships end and nothing there is read or sold.
adminRoutes.post("/admin/releases/:id/close-page", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  found(await writersDomain.closePageAsAdmin(c.get("db"), id, readBilling(c)));
  await audit(c, "writer.close", { id });
  return c.json({ ok: true });
});

adminRoutes.delete("/admin/clubs/:id", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  const name = await adminRepo.clubNameAdmin(c.get("db"), id);
  if (name === null) throw errors.notFound("Nothing with that id.");
  return previewOrPerform(c, (await parseOptionalJson(c, confirmOnly)).confirm, {
    kind: "delete-club",
    from: "club",
    to: "deleted",
    target: { id, name },
    summary: `${name}, its talk, and its seats are erased, and its paid seats are refunded. This cannot be undone.`,
    auditAction: "club.delete",
    async apply() {
      // Its paid seats are refunded and its monthly seats stopped before its rows go.
      await readBilling(c).closeReadBilling(id, "canceled");
      return (await clubsRepo.deleteClub(c.get("db"), id)) ? { id } : null;
    },
  });
});

adminRoutes.post("/admin/notifications/broadcast", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const { confirm, ...input } = await parseJson(
    c,
    noticeInput.extend({ type: z.string().max(60).default("system"), confirm: confirmToken }),
  );
  const readers = await adminRepo.countNoticeReaders(c.get("db"));
  return previewOrPerform(c, confirm, {
    kind: "broadcast",
    from: "unsent",
    to: await sha256Hex(JSON.stringify(input)), // the token sends these words and no others
    target: { id: "everyone" },
    summary: `"${input.title}" goes to every active reader (${readers}). It cannot be recalled.`,
    auditAction: "notification.broadcast",
    apply: async () => ({
      title: input.title,
      recipients: await adminRepo.sendNotice(c.get("db"), input),
    }),
  });
});

const announcementInput = z.object({
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(5000),
  placement: z.enum(["banner", "home", "journal"]).optional(),
  linkUrl: webUrl(1000).nullable().optional(),
  linkLabel: z.string().max(120).nullable().optional(),
  isActive: z.boolean().optional(),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
});

adminRoutes.post("/admin/announcements", rateLimit("write"), async (c) => {
  const admin = requireAdmin(c);
  const input = await parseJson(c, announcementInput);
  const id = await adminRepo.createAnnouncement(c.get("db"), input, admin.id);
  await audit(c, "announcement.create", { id, title: input.title });
  return c.json({ id }, 201);
});

adminRoutes.patch("/admin/announcements/:id", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  const input = await parseJson(c, somethingIn(announcementInput.partial()));
  found(await adminRepo.updateAnnouncement(c.get("db"), id, input));
  await audit(c, "announcement.update", { id });
  return c.json({ ok: true });
});

adminRoutes.delete("/admin/announcements/:id", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  found(await adminRepo.deleteAnnouncement(c.get("db"), id));
  await audit(c, "announcement.delete", { id });
  return c.json({ ok: true });
});
