// Delivery of one notification: the gate (domain/push) says push, email copy, wait for quiet hours to end, or nothing; this sends Expo
// messages and the email, prunes tokens Expo reports DeviceNotRegistered, and keeps each ticket for its receipt. fetch, the clock and
// the mailer are injected so the pipeline is integration-testable. In-app notifications are unaffected.
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { Db } from "../db";
import { planDelivery, type PushCategory } from "../domain/push";
import * as notificationsRepo from "../repositories/notifications";
import * as pushRepo from "../repositories/push";
import {
  buildExpoMessages,
  deadTokensFromTickets,
  EXPO_RECEIPT_BATCH,
  fetchExpoReceipts,
  sendExpoPush,
} from "./expo";

/** What the mailer is handed. Text of notes, posts and chapters is never in it: only names and titles. */
export type NotificationEmail = {
  to: string;
  userId: string;
  type: string;
  category: PushCategory;
  title: string;
  body: string | null;
  data: Record<string, unknown> | null;
};

export type PushDeps = {
  fetchImpl: typeof fetch;
  nowUtcMs: number;
  /** Throws when the mail did not go. Absent: no email copies are sent. */
  sendEmail?: (mail: NotificationEmail) => Promise<void>;
  /** Whether a mailer's error means the address can never be mailed, so the copy is given up rather than tried again. */
  isUndeliverable?: (error: unknown) => boolean;
};

export type DeliverResult = {
  delivered: number;
  pruned: number;
  emailed: boolean;
  reason: "ok" | "no_context" | "no_channel" | "category_off" | "quiet_hours" | "unknown_category";
};

const nothing = { delivered: 0, pruned: 0, emailed: false };

/** Sends what is due now. `quiet_hours` leaves the row unsent with a later deliver_at; a throw leaves it for the next sweep. */
export async function deliverPush(
  db: Db,
  deps: PushDeps,
  notificationId: string,
): Promise<DeliverResult> {
  const ctx = await pushRepo.loadDeliveryContext(db, notificationId);
  if (!ctx) return { ...nothing, reason: "no_context" };
  const { notification } = ctx;

  const plan = planDelivery({
    notificationType: notification.type,
    prefs: ctx.prefs,
    timezone: ctx.timezone,
    nowUtcMs: deps.nowUtcMs,
    hasPushToken: ctx.tokens.length > 0,
  });
  if (plan.action === "skip") return { ...nothing, reason: plan.reason };
  if (plan.action === "wait") {
    await notificationsRepo.delayUntil(db, notificationId, plan.until);
    return { ...nothing, reason: "quiet_hours" };
  }

  // The email goes first and is recorded at once, so a push that then fails is tried again without a second email.
  let emailed = false;
  let emailError: unknown = null;
  if (plan.email && deps.sendEmail && ctx.email && !notification.emailedAt) {
    try {
      await deps.sendEmail({
        to: ctx.email,
        userId: notification.userId,
        type: notification.type,
        category: plan.category,
        title: notification.title,
        body: notification.body,
        data: notification.data,
      });
      await notificationsRepo.markEmailed(db, notificationId, deps.nowUtcMs);
      emailed = true;
    } catch (err) {
      if (!deps.isUndeliverable?.(err)) emailError = err;
    }
  }

  let delivered = 0;
  let pruned = 0;
  if (plan.push) {
    const messages = buildExpoMessages(
      ctx.tokens.map((t) => t.token),
      {
        title: notification.title,
        body: notification.body,
        data: { notificationId, type: notification.type, ...notification.data },
      },
    );
    const tickets = await sendExpoPush(messages, deps.fetchImpl);
    const dead = deadTokensFromTickets(messages, tickets);
    if (dead.length > 0) await pushRepo.pruneTokens(db, dead);
    pruned = dead.length;
    await pushRepo.saveTickets(
      db,
      tickets.flatMap((t, i) =>
        t.status === "ok" && t.id ? [{ ticketId: t.id, token: messages[i].to }] : [],
      ),
      deps.nowUtcMs,
    );
    delivered = tickets.filter((t) => t.status === "ok").length;
    // Nothing got through and the cause was not a dead token (Expo down, a network error): throw, so the sweep leaves
    // pushed_at unset and the next sweep tries again, instead of recording a notification nobody received as delivered.
    const failure = tickets.find(
      (t) => t.status === "error" && t.details?.error !== "DeviceNotRegistered",
    );
    if (delivered === 0 && failure)
      throw new Error(`push not delivered: ${failure.message ?? "error"}`);
  }

  if (emailError) {
    // The reader got the push: the lost copy is logged, not retried, since a retry would push again.
    if (delivered === 0) throw emailError;
    logEvent("notification_email_failed", { error: emailError }, { level: "error" });
  }
  if (delivered === 0 && !emailed && !notification.emailedAt)
    return { ...nothing, pruned, reason: "no_channel" };
  return { delivered, pruned, emailed, reason: "ok" };
}

export type SweepResult = { scanned: number; delivered: number; emailed: number };

/** How long past its time a notification is still worth sending. */
export const DELIVERY_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Sends each notification whose time has come, once: pushed_at is set when it is settled, so one that threw is retried by the next sweep until it ages out, and one held for quiet hours is picked up when they end. */
export async function sweepPushDeliveries(db: Db, deps: PushDeps): Promise<SweepResult> {
  const rows = await notificationsRepo.listDue(
    db,
    deps.nowUtcMs - DELIVERY_WINDOW_MS,
    deps.nowUtcMs,
  );
  let delivered = 0;
  let emailed = 0;
  for (const n of rows) {
    try {
      const res = await deliverPush(db, deps, n.id);
      if (res.reason !== "quiet_hours") await notificationsRepo.markPushed(db, n.id, deps.nowUtcMs);
      if (res.delivered > 0) delivered++;
      if (res.emailed) emailed++;
    } catch (err) {
      logEvent("push_delivery_failed", { error: err }, { level: "error" });
    }
  }
  return { scanned: rows.length, delivered, emailed };
}

/** Expo has a receipt about 15 minutes after a send and drops it after 24 hours (docs.expo.dev/push-notifications/sending-notifications). */
const RECEIPT_READY_MS = 15 * 60 * 1000;
const RECEIPT_GONE_MS = 24 * 60 * 60 * 1000;

export type ReceiptSweepResult = { checked: number; pruned: number; errors: number };

/** Reads the receipts of earlier sends: a token Apple or Google no longer knows is deleted; any other fault is logged by its code. */
export async function sweepPushReceipts(
  db: Db,
  deps: Pick<PushDeps, "fetchImpl" | "nowUtcMs">,
): Promise<ReceiptSweepResult> {
  await pushRepo.deleteTicketsBefore(db, deps.nowUtcMs - RECEIPT_GONE_MS);
  const tickets = await pushRepo.ticketsBefore(
    db,
    deps.nowUtcMs - RECEIPT_READY_MS,
    EXPO_RECEIPT_BATCH,
  );
  if (tickets.length === 0) return { checked: 0, pruned: 0, errors: 0 };
  const receipts = await fetchExpoReceipts(
    tickets.map((t) => t.ticketId),
    deps.fetchImpl,
  );
  const answered = tickets.filter((t) => receipts[t.ticketId]);
  const dead = new Set<string>();
  const faults = new Map<string, number>();
  for (const t of answered) {
    const receipt = receipts[t.ticketId];
    if (receipt.status !== "error") continue;
    const code = receipt.details?.error ?? "unknown";
    if (code === "DeviceNotRegistered") dead.add(t.token);
    else faults.set(code, (faults.get(code) ?? 0) + 1);
  }
  await pushRepo.pruneTokens(db, [...dead]);
  await pushRepo.deleteTickets(
    db,
    answered.map((t) => t.ticketId),
  );
  // InvalidCredentials, MismatchSenderId: the push keys in EAS need attention, and nothing reaches that platform until then.
  for (const [code, count] of faults)
    logEvent("push_receipt_error", { code, count }, { level: "error" });
  const errors = [...faults.values()].reduce((a, b) => a + b, 0);
  return { checked: answered.length, pruned: dead.size, errors };
}
