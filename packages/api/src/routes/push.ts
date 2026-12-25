import {
  markNotificationsReadInput,
  notificationPrefsInput,
  notificationsRepo,
  profilesRepo,
  push,
  pushRegisterInput,
  pushRepo,
  views,
} from "@foxing/core";
import { Hono } from "hono";
import { errors } from "../error";
import { parseJson, queryText, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const pushRoutes = new Hono<Env>();

pushRoutes.post("/push/register", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const { token, platform } = await parseJson(c, pushRegisterInput);
  await pushRepo.registerToken(c.get("db"), session.id, token, platform);
  return c.json({ ok: true }, 201);
});

pushRoutes.delete("/push/:token", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  await pushRepo.deleteToken(c.get("db"), session.id, c.req.param("token"));
  return c.json({ ok: true });
});

pushRoutes.get("/notifications", async (c) => {
  const session = requireSession(c);
  return c.json(
    await views.notifications(c.get("db"), session.id, { cursor: queryText(c, "cursor") }),
  );
});

pushRoutes.post("/notifications/read", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const body = await parseJson(c, markNotificationsReadInput);
  if ("ids" in body) await notificationsRepo.markRead(c.get("db"), session.id, body.ids);
  else await notificationsRepo.markAllRead(c.get("db"), session.id);
  return c.json({ ok: true });
});

pushRoutes.patch("/me/notification-prefs", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const { quietHours, ...changed } = await parseJson(c, notificationPrefsInput);
  const profile = c.get("profile");
  if (!profile) throw errors.notFound("Onboard before editing your settings.");
  const stored = profile.notificationPrefs ?? {};
  await profilesRepo.setNotificationPrefs(c.get("db"), session.id, {
    ...stored,
    ...changed,
    // Per kind, so a settings page opened before an unsubscribe cannot switch that email back on by saving.
    categories: { ...stored.categories, ...changed.categories },
    emailCategories: { ...stored.emailCategories, ...changed.emailCategories },
    // null switches quiet hours off; left out keeps them.
    quietHours: quietHours === undefined ? stored.quietHours : quietHours,
  });
  return c.json({ ok: true });
});

pushRoutes.get("/today", async (c) => {
  const session = requireSession(c);
  return c.json(await views.today(c.get("db"), session.id, Date.now()));
});

// The link in a notification email, and the mail app's own one-click button (RFC 8058 posts here with no session): the signed token is
// the whole proof, so there is no rate limit to turn a mail provider's shared address away. Turns off that category's email copies only.
pushRoutes.post("/email/unsubscribe", async (c) => {
  const secret = c.env.EMAIL_LINK_SECRET;
  const found = secret ? await push.readUnsubscribeToken(secret, c.req.query("token") ?? "") : null;
  if (!found) throw errors.notFound("That unsubscribe link is not valid.");
  await push.setEmailCategory(c.get("db"), found.userId, found.category, false);
  return c.json({ ok: true });
});
