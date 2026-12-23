// Copies of child safety reports that outlive the accounts and the writing they name (schema/social.ts reportCopies).
import { and, desc, eq, isNull, lt, or, type SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { Db } from "../db";
import { CHILD_SAFETY } from "../enums";
import { reportCopies, reports } from "../schema";

/** One year from the day it was sent (18 U.S.C. 2258A(h)). */
function yearOn(from: Date): Date {
  const until = new Date(from);
  until.setUTCFullYear(until.getUTCFullYear() + 1);
  return until;
}

type Sent = { reference: string; at: Date };
const sentFields = ({ reference, at }: Sent) => ({
  sentAt: at,
  sentReference: reference,
  keepUntil: yearOn(at),
});

const person = (
  id: SQL,
) => sql`json((SELECT json_object('id', u.id, 'username', p.username, 'name', p.display_name,
    'email', u.email, 'ip', (SELECT ip_address FROM session WHERE user_id = u.id ORDER BY updated_at DESC LIMIT 1))
  FROM user u LEFT JOIN profiles p ON p.id = u.id WHERE u.id = ${id}))`;

/** Copies the open reports `where` picks, each with the people in it as they are now. */
function copyReports(db: Db, where: SQL | undefined, sent?: Sent) {
  const f = sent && sentFields(sent);
  return db.insert(reportCopies)
    .select(sql`SELECT id, json_object('targetType', target_type, 'targetId', target_id, 'reason', reason, 'note', note,
      'text', reported_text, 'image', reported_image, 'reportedAt', created_at,
      'read', (SELECT name FROM clubs WHERE clubs.id = reports.club_id),
      'reporter', ${person(sql`reports.reporter_id`)}, 'reported', ${person(sql`reports.reported_user_id`)}),
      ${f?.sentAt.getTime() ?? null}, ${f?.sentReference ?? null}, ${f?.keepUntil.getTime() ?? null}
    FROM reports WHERE ${and(eq(reports.status, "open"), where)}`);
}

/**
 * Run before an account is deleted: its unanswered child safety reports, by it or about it, wait for an admin as copies. Every other
 * report about it loses the words and the picture it kept: they are the person's, and go with them.
 */
export function keepBeforeErasure(db: Db, userId: string) {
  const theirs = and(
    eq(reports.reason, CHILD_SAFETY),
    or(eq(reports.reporterId, userId), eq(reports.reportedUserId, userId)),
  );
  return [
    copyReports(db, theirs),
    db.delete(reports).where(and(eq(reports.status, "open"), theirs)),
    db
      .update(reports)
      .set({ reportedText: null, reportedImage: null })
      .where(eq(reports.reportedUserId, userId)),
  ] as const;
}

/** An admin sent this open report to NCMEC. The copy, the answer and `down`, which takes the thing down, are one batch. */
export async function sendReport(
  db: Db,
  id: string,
  reference: string,
  down: BatchItem<"sqlite">[],
) {
  const sent = { reference, at: new Date() };
  await db.batch([
    copyReports(db, eq(reports.id, id), sent),
    db
      .update(reports)
      .set({ status: "actioned", handledAt: sent.at })
      .where(and(eq(reports.id, id), eq(reports.status, "open"))),
    ...down,
  ]);
}

const waiting = (id: string) => and(eq(reportCopies.id, id), isNull(reportCopies.sentAt));

/** The same answer for a copy whose account is gone. False when none waits under that id. */
export async function sendCopy(db: Db, id: string, reference: string): Promise<boolean> {
  const rows = await db
    .update(reportCopies)
    .set(sentFields({ reference, at: new Date() }))
    .where(waiting(id))
    .returning({ id: reportCopies.id });
  return rows.length > 0;
}

/** An admin found nothing to send in a waiting copy, so nothing is kept. */
export async function dropCopy(db: Db, id: string): Promise<boolean> {
  const rows = await db.delete(reportCopies).where(waiting(id)).returning({ id: reportCopies.id });
  return rows.length > 0;
}

/** Those still waiting for an answer first, then the newest sent. */
export async function listCopies(db: Db) {
  return db
    .select()
    .from(reportCopies)
    .orderBy(desc(isNull(reportCopies.sentAt)), desc(reportCopies.sentAt));
}

/** Copies whose year is over. */
export async function sweepCopies(db: Db, now = new Date()): Promise<void> {
  await db.delete(reportCopies).where(lt(reportCopies.keepUntil, now));
}
