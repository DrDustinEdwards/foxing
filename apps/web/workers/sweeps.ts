// The jobs made of several steps, and the sweep that writes and sends readers' notices.
import { adminEmails } from "@dustinedwards/site-runtime/access";
import { errorMessage } from "@dustinedwards/site-runtime/log";
import {
  clubMeetingsDomain,
  clubSweeps,
  createDb,
  dailyMessage,
  push,
  reportNotices,
  seatsDomain,
} from "@foxing/core";
import { emailUndeliverable, sendNotificationEmail } from "../app/lib/email.server";

/**
 * Each step of a job runs whatever the one before did, so a fault in one never holds back the next. The job still fails, and its
 * error names every step that did (/health and the logs show it).
 */
export async function runSteps(steps: Record<string, () => Promise<unknown>>): Promise<unknown[]> {
  const faults: Error[] = [];
  const done: unknown[] = [];
  for (const [name, step] of Object.entries(steps)) {
    try {
      done.push(await step());
    } catch (error) {
      faults.push(new Error(`${name}: ${errorMessage(error)}`, { cause: error }));
    }
  }
  if (faults.length > 0) throw new AggregateError(faults, faults.map((f) => f.message).join("; "));
  return done;
}

// Kept off the write path so core stays binding-free: writes the daily message of each reader whose time has come, sends what is due
// as a push, an email copy or both, and reads the receipts of earlier pushes.
export async function runPushSweep(env: Env): Promise<void> {
  const db = createDb(env.DB);
  const deps = { fetchImpl: fetch, nowUtcMs: Date.now() };
  await runSteps({
    "daily messages": () => dailyMessage.writeDailyMessages(db, deps.nowUtcMs),
    "chapters not ready": () => dailyMessage.writeChapterNotReady(db, deps.nowUtcMs),
    "due polls": () => clubSweeps.closeDuePolls(db, deps.nowUtcMs, env.MEDIA),
    "meeting reminders": () => clubSweeps.writeMeetingReminders(db, deps.nowUtcMs),
    "waiting list": () => seatsDomain.seatTheWaiting(db, new Date(deps.nowUtcMs)),
    "meeting places": () => clubMeetingsDomain.freeMeetingPlaces(db, new Date(deps.nowUtcMs)),
    "report notices": () =>
      reportNotices.writeReportNotices(
        db,
        adminEmails(env),
        env.TEST_ACCOUNTS.split(","),
        deps.nowUtcMs,
      ),
    deliveries: () =>
      push.sweepPushDeliveries(db, {
        ...deps,
        // Without the link key no unsubscribe link can be signed, so no email copy is sent at all.
        sendEmail: env.EMAIL_LINK_SECRET ? (mail) => sendNotificationEmail(env, mail) : undefined,
        isUndeliverable: emailUndeliverable,
      }),
    receipts: () => push.sweepPushReceipts(db, deps),
  });
}
