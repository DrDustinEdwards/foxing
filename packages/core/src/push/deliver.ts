// Push delivery for one notification: gate on prefs + quiet hours (domain/push), send Expo messages, prune tokens Expo reports
// DeviceNotRegistered. fetch and clock are injected so the pipeline is integration-testable with a stub fetch. In-app notifications are unaffected.
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { Db } from "../db";
import { shouldDeliverPush } from "../domain/push";
import * as notificationsRepo from "../repositories/notifications";
import * as pushRepo from "../repositories/push";
import { buildExpoMessages, deadTokensFromTickets, sendExpoPush } from "./expo";

export type PushDeps = {
  fetchImpl: typeof fetch;
  nowUtcMs: number;
};

export type DeliverResult = {
  delivered: number;
  pruned: number;
  reason: "ok" | "no_context" | "no_tokens" | "category_off" | "quiet_hours" | "unknown_category";
};

export async function deliverPush(
  db: Db,
  deps: PushDeps,
  notificationId: string,
): Promise<DeliverResult> {
  const ctx = await pushRepo.loadDeliveryContext(db, notificationId);
  if (!ctx) return { delivered: 0, pruned: 0, reason: "no_context" };

  const decision = shouldDeliverPush({
    notificationType: ctx.notification.type,
    prefs: ctx.prefs,
    timezone: ctx.timezone,
    nowUtcMs: deps.nowUtcMs,
  });
  if (!decision.deliver) return { delivered: 0, pruned: 0, reason: decision.reason };
  if (ctx.tokens.length === 0) return { delivered: 0, pruned: 0, reason: "no_tokens" };

  const messages = buildExpoMessages(
    ctx.tokens.map((t) => t.token),
    {
      title: ctx.notification.title,
      body: ctx.notification.body,
      data: { notificationId, ...ctx.notification.data },
    },
  );
  const tickets = await sendExpoPush(messages, deps.fetchImpl);
  const dead = deadTokensFromTickets(messages, tickets);
  if (dead.length > 0) await pushRepo.pruneTokens(db, dead);

  const delivered = tickets.filter((t) => t.status === "ok").length;
  // Nothing got through and the cause was not a dead token (Expo down, a network error): throw, so the sweep leaves
  // pushed_at unset and the next sweep tries again, instead of recording a notification nobody received as delivered.
  const failure = tickets.find(
    (t) => t.status === "error" && t.details?.error !== "DeviceNotRegistered",
  );
  if (delivered === 0 && failure)
    throw new Error(`push not delivered: ${failure.message ?? "error"}`);

  return { delivered, pruned: dead.length, reason: "ok" };
}

export type SweepResult = { scanned: number; delivered: number };

/** Delivers each notification created since a cutoff once: pushed_at is set after delivery finishes, so one that threw is retried by the next sweep until it ages out. */
export async function sweepPushDeliveries(
  db: Db,
  deps: PushDeps,
  sinceMs: number,
): Promise<SweepResult> {
  const rows = await notificationsRepo.listUnpushedSince(db, sinceMs);
  let delivered = 0;
  for (const n of rows) {
    try {
      const res = await deliverPush(db, deps, n.id);
      await notificationsRepo.markPushed(db, n.id, deps.nowUtcMs);
      if (res.delivered > 0) delivered++;
    } catch (err) {
      logEvent("push_delivery_failed", { error: err }, { level: "error" });
    }
  }
  return { scanned: rows.length, delivered };
}
