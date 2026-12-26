// The jobs made of several steps, the sweep that writes and sends readers' notices, and the weekly read of Project Gutenberg's list.
import { adminEmails } from "@dustinedwards/site-runtime/access";
import { CRON_SKIPPED } from "@dustinedwards/site-runtime/cron";
import { errorMessage } from "@dustinedwards/site-runtime/log";
import {
  clubMeetingsDomain,
  clubSweeps,
  createDb,
  dailyMessage,
  push,
  reportNotices,
  seatsDomain,
  syncGutenbergTitles,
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

const WEEK_MS = 7 * 86_400_000;

/**
 * Project Gutenberg asks that its catalog feed be fetched at most once a week. The job's trigger is daily, so it skips itself until
 * its last success is a week old (less the hour a run may take), or the titles are gone. A skip records no success, so a failed
 * week is tried again the next day.
 */
export async function runGutenbergTitles(env: Env, now = Date.now()) {
  const last = await env.DB.prepare(
    `SELECT last_ok_at AS at, EXISTS (SELECT 1 FROM gutenberg_titles) AS filled FROM cron_runs WHERE name = 'gutenberg-titles'`,
  ).first<{ at: number | null; filled: number }>();
  if (last?.filled && (last.at ?? 0) > now - WEEK_MS + 3_600_000) return CRON_SKIPPED;
  return syncGutenbergTitles(createDb(env.DB), fetch);
}
