// Copies of child safety reports, and of reports an admin keeps, that outlive the accounts and the writing they name
// (schema/social.ts reportCopies).
import { and, desc, eq, inArray, isNull, ne, or, type SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { Db } from "../db";
import { CHILD_SAFETY } from "../enums";
import { keptRecords, reportCopies, reports } from "../schema";
import { yearsFrom } from "./kept-records";

type Sent = { reference: string; at: Date };
const sentFields = ({ reference, at }: Sent) => ({
  sentAt: at,
  sentReference: reference,
  // One year from the day it was sent (18 U.S.C. 2258A(h)).
  keepUntil: yearsFrom(at, 1),
});

const person = (
  id: SQL,
) => sql`json((SELECT json_object('id', u.id, 'username', p.username, 'name', p.display_name,
    'email', u.email, 'ip', (SELECT ip_address FROM session WHERE user_id = u.id ORDER BY updated_at DESC LIMIT 1),
    'ipAt', (SELECT updated_at FROM session WHERE user_id = u.id ORDER BY updated_at DESC LIMIT 1))
  FROM user u LEFT JOIN profiles p ON p.id = u.id WHERE u.id = ${id}))`;

type Fields = Partial<ReturnType<typeof sentFields>>;
const kept = (db: Db) => db.select({ id: keptRecords.id }).from(keptRecords);

/** Copies the reports `where` picks, each with the people in it as they are now. */
function copyReports(db: Db, where: SQL | undefined, f: Fields = {}) {
  return db.insert(reportCopies)
    .select(sql`SELECT id, json_object('targetType', target_type, 'targetId', target_id, 'reason', reason, 'note', note,
      'text', reported_text, 'image', reported_image, 'reportedAt', created_at,
      'read', (SELECT name FROM clubs WHERE clubs.id = reports.club_id),
      'reporter', ${person(sql`reports.reporter_id`)}, 'reported', ${person(sql`reports.reported_user_id`)}),
      ${f.sentAt?.getTime() ?? null}, ${f.sentReference ?? null}, ${f.keepUntil?.getTime() ?? null}
    FROM reports WHERE ${where}`);
}

/**
 * Run before an account is deleted: its unanswered child safety reports, by it or about it, wait for an admin as copies, and the
 * answered reports about it go with it. One an admin keeps, by it or about it, is copied, since the people in it are gone from the
 * report itself: the copy is due at once, so the hold alone keeps it.
 */
export function keepBeforeErasure(db: Db, userId: string) {
  const about = eq(reports.reportedUserId, userId);
  const involved = or(eq(reports.reporterId, userId), about);
  const theirs = and(eq(reports.status, "open"), eq(reports.reason, CHILD_SAFETY), involved);
  return [
    copyReports(db, theirs),
    db.delete(reports).where(theirs),
    // One sent to NCMEC has its copy already, under the same id.
    copyReports(db, and(involved, inArray(reports.id, kept(db))), {
      keepUntil: new Date(),
    }).onConflictDoNothing(),
    db.delete(reports).where(and(ne(reports.status, "open"), about)),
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
    // A report an admin keeps may have its copy already, made while the account it names was still there.
    copyReports(
      db,
      and(eq(reports.id, id), eq(reports.status, "open")),
      sentFields(sent),
    ).onConflictDoUpdate({ target: reportCopies.id, set: sentFields(sent) }),
    // Taken down before the report closes: each statement runs only while it is open (safety.ts stillOpen).
    ...down,
    db
      .update(reports)
      .set({ status: "actioned", handledAt: sent.at })
      .where(and(eq(reports.id, id), eq(reports.status, "open"))),
  ]);
}

/** Copies nobody has answered. One kept for an admin's hold has a `keepUntil` and waits for no answer. */
export const unanswered = and(isNull(reportCopies.sentAt), isNull(reportCopies.keepUntil));
const waiting = (id: string) => and(eq(reportCopies.id, id), unanswered);

/** The same answer for a copy whose account is gone. False when none waits under that id. */
export async function sendCopy(db: Db, id: string, reference: string): Promise<boolean> {
  const rows = await db
    .update(reportCopies)
    .set(sentFields({ reference, at: new Date() }))
    .where(waiting(id))
    .returning({ id: reportCopies.id });
  return rows.length > 0;
}

/**
 * An admin found nothing to send in a waiting copy, so nothing is kept, unless an admin keeps it: that one is answered
 * and due at once, so the hold alone keeps it.
 */
export async function dropCopy(db: Db, id: string): Promise<boolean> {
  const [held, dropped] = await db.batch([
    db
      .update(reportCopies)
      .set({ keepUntil: new Date() })
      .where(and(waiting(id), inArray(reportCopies.id, kept(db))))
      .returning({ id: reportCopies.id }),
    db.delete(reportCopies).where(waiting(id)).returning({ id: reportCopies.id }),
  ]);
  return held.length + dropped.length > 0;
}

/** Those still waiting for an answer first, then the newest sent. */
/** The copies still waiting first, then the newest sent: at most `limit`, so years of sent ones never load at once. */
export async function listCopies(db: Db, limit = 100) {
  return db
    .select()
    .from(reportCopies)
    .orderBy(desc(sql`${unanswered}`), desc(reportCopies.sentAt))
    .limit(limit);
}
