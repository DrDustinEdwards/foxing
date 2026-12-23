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
import { DAY_MS } from "../time";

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
  reason: "ok" | "no_context" | "no_channel" | "category_off" | "quiet_hours";
  /** With `quiet_hours`: when they end. */
  until?: number;
};

const nothing = { delivered: 0, pruned: 0, emailed: false };

/** Nothing reached the reader, so the notification is safe to send again. Any other throw may follow a send, and is not retried. */
export class NotSent extends Error {}

/** How long past its time a notification is still worth sending. */
export const DELIVERY_WINDOW_MS = DAY_MS;
/** A send that did not go is tried again after this long. */
const RETRY_AFTER_MS = 15 * 60 * 1000;

/** Sends what is due now. `quiet_hours` sends nothing and says when they end (`until`); NotSent means nothing went and a retry is safe. */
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
    overdue: deps.nowUtcMs - notification.createdAt.getTime() > 2 * DELIVERY_WINDOW_MS,
  });
  if (plan.action === "skip") return { ...nothing, reason: plan.reason };
  if (plan.action === "wait") return { ...nothing, reason: "quiet_hours", until: plan.until };

  // The email goes first and is recorded at once, so a push that then fails is tried again without a second email.
  let emailed = false;
  let emailError: unknown = null;
  if (plan.email && deps.sendEmail && ctx.email && !notification.emailedAt) {
    let sent = false;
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
      sent = true;
    } catch (err) {
      if (!deps.isUndeliverable?.(err)) emailError = err;
    }
    // Outside the try: if this write fails the mail has still gone, so it must not read as a mail that can be sent again.
    if (sent) await notificationsRepo.markEmailed(db, notificationId, deps.nowUtcMs);
    emailed = sent;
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
    delivered = tickets.filter((t) => t.status === "ok").length;
    // The push has gone: a failed write here costs a receipt or leaves a dead token for the receipt sweep, never a second push.
    try {
      await pushRepo.pruneTokens(db, dead);
      pruned = dead.length;
      await pushRepo.saveTickets(
        db,
        tickets.flatMap((t, i) =>
          t.status === "ok" && t.id ? [{ ticketId: t.id, token: messages[i].to }] : [],
        ),
        deps.nowUtcMs,
      );
    } catch (err) {
      logEvent("push_ticket_save_failed", { error: err }, { level: "error" });
    }
    // Every phone was gone: planned again with none, the notification goes by email.
    if (pruned === messages.length && !emailed)
      return { ...(await deliverPush(db, deps, notificationId)), pruned };
    // Nothing got through and the cause was one a later try can cure (Expo down, its rate limit): NotSent, so the sweep
    // tries again instead of recording a notification nobody received as delivered.
    const failure = tickets.find(
      (t) =>
        t.status === "error" &&
        t.details?.error !== "DeviceNotRegistered" &&
        t.details?.error !== "MessageTooBig",
    );
    if (delivered === 0 && failure)
      throw new NotSent(`push not delivered: ${failure.message ?? "error"}`);
  }

  if (emailError) {
    // The reader got the push: the lost copy is logged, not retried, since a retry would push again.
    if (delivered === 0) throw new NotSent("email not sent", { cause: emailError });
    logEvent("notification_email_failed", { error: emailError }, { level: "error" });
  }
  if (delivered === 0 && !emailed && !notification.emailedAt)
    return { ...nothing, pruned, reason: "no_channel" };
  return { delivered, pruned, emailed, reason: "ok" };
}

export type SweepResult = { scanned: number; delivered: number; emailed: number };

/** The cron job is cut off at four minutes: stop taking rows well before, and leave the rest to the next sweep. */
const SWEEP_BUDGET_MS = 3 * 60 * 1000;

/** Sends each notification whose time has come, once. A row is claimed (pushed_at set) before anything is sent and given back only when
 * nothing went: held for quiet hours until they end, or after a failed send for another try a while later, until it is a day old. */
export async function sweepPushDeliveries(db: Db, deps: PushDeps): Promise<SweepResult> {
  const started = Date.now();
  const rows = await notificationsRepo.listDue(
    db,
    deps.nowUtcMs - DELIVERY_WINDOW_MS,
    deps.nowUtcMs,
  );
  let delivered = 0;
  let emailed = 0;
  for (const n of rows) {
    if (Date.now() - started > SWEEP_BUDGET_MS) break;
    if (!(await notificationsRepo.claim(db, n.id, deps.nowUtcMs))) continue;
    try {
      const res = await deliverPush(db, deps, n.id);
      if (res.until) await notificationsRepo.release(db, n.id, res.until);
      if (res.delivered > 0) delivered++;
      if (res.emailed) emailed++;
    } catch (err) {
      logEvent("push_delivery_failed", { error: err }, { level: "error" });
      if (err instanceof NotSent && deps.nowUtcMs - n.createdAt.getTime() < DELIVERY_WINDOW_MS)
        await notificationsRepo.release(db, n.id, deps.nowUtcMs + RETRY_AFTER_MS);
    }
  }
  return { scanned: rows.length, delivered, emailed };
}

/** Expo has a receipt about 15 minutes after a send and drops it after 24 hours (docs.expo.dev/push-notifications/sending-notifications). */
const RECEIPT_READY_MS = 15 * 60 * 1000;
const RECEIPT_GONE_MS = DAY_MS;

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
