// What an admin writes to readers: a notice to one or to all of them, and the announcements pages show. Mounted beside admin.ts.
import { sha256Hex } from "@dustinedwards/site-runtime/encoding";
import { adminRepo, webUrl } from "@foxing/core";
import { Hono } from "hono";
import { z } from "zod";
import { errors } from "../error";
import { parseJson } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";
import {
  audit,
  confirmToken,
  found,
  previewOrPerform,
  requireAdmin,
  somethingIn,
} from "./admin-shared";

export const adminNoticeRoutes = new Hono<Env>();

const noticeInput = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().max(2000).nullable().optional(),
});

adminNoticeRoutes.post("/admin/users/:id/notify", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  const input = await parseJson(c, noticeInput);
  found((await adminRepo.sendNotice(c.get("db"), { type: "system", ...input }, id)) > 0);
  return c.json({ ok: true, ...(await audit(c, "user.notify", { id, title: input.title })) });
});

adminNoticeRoutes.post("/admin/notifications/broadcast", rateLimit("write"), async (c) => {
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
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(5000),
  placement: z.enum(["banner", "home", "journal"]).optional(),
  linkUrl: webUrl(1000).nullable().optional(),
  linkLabel: z.string().max(120).nullable().optional(),
  isActive: z.boolean().optional(),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
});

/** An announcement that ends before it starts would never show, and say nothing about why. */
function inOrder<T extends { startsAt?: Date | null; endsAt?: Date | null }>(input: T): T {
  if (input.startsAt && input.endsAt && input.endsAt <= input.startsAt)
    throw errors.validation([{ path: "endsAt", message: "An announcement ends after it starts." }]);
  return input;
}

adminNoticeRoutes.post("/admin/announcements", rateLimit("write"), async (c) => {
  const admin = requireAdmin(c);
  const input = inOrder(await parseJson(c, announcementInput));
  const id = await adminRepo.createAnnouncement(c.get("db"), input, admin.id);
  return c.json(
    { id, ...(await audit(c, "announcement.create", { id, title: input.title })) },
    201,
  );
});

adminNoticeRoutes.patch("/admin/announcements/:id", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  const input = await parseJson(c, somethingIn(announcementInput.partial()));
  // A date sent alone is weighed against the one already there.
  if ("startsAt" in input || "endsAt" in input)
    inOrder({ ...(await adminRepo.announcementDates(c.get("db"), id)), ...input });
  found(await adminRepo.updateAnnouncement(c.get("db"), id, input));
  return c.json({ ok: true, ...(await audit(c, "announcement.update", { id })) });
});

adminNoticeRoutes.delete("/admin/announcements/:id", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const id = c.req.param("id");
  found(await adminRepo.deleteAnnouncement(c.get("db"), id));
  return c.json({ ok: true, ...(await audit(c, "announcement.delete", { id })) });
});
