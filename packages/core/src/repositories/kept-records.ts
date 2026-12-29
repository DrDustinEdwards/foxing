// What the nightly clean-up erases once its time is over, and what an admin has told it to leave (schema/social.ts keptRecords).
import { and, asc, eq, lt, ne, notInArray, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Db } from "../db";
import { keptRecords, reportCopies, reports } from "../schema";

/** Reports go this long after their answer. */
const REPORT_YEARS = 1;

export function yearsFrom(from: Date, years: number): Date {
  const at = new Date(from);
  at.setUTCFullYear(at.getUTCFullYear() + years);
  return at;
}

/** Not among the records an admin keeps. */
const notKept = (db: Db, id: SQLiteColumn) =>
  notInArray(id, db.select({ id: keptRecords.id }).from(keptRecords));

export const listKept = (db: Db) =>
  db.select().from(keptRecords).orderBy(asc(keptRecords.createdAt));

/** False when there is no such report. */
export async function keep(db: Db, id: string): Promise<boolean> {
  // One statement, so the nightly clean-up cannot take the record between the look and the hold.
  const there = sql`EXISTS (SELECT 1 FROM ${reports} WHERE ${reports.id} = ${id})
    OR EXISTS (SELECT 1 FROM ${reportCopies} WHERE ${reportCopies.id} = ${id})`;
  const [, [kept]] = await db.batch([
    db
      .insert(keptRecords)
      .select(sql`SELECT ${id}, ${Date.now()} WHERE ${there}`)
      .onConflictDoNothing(),
    db.select({ id: keptRecords.id }).from(keptRecords).where(eq(keptRecords.id, id)),
  ]);
  return !!kept;
}

export async function letGo(db: Db, id: string): Promise<boolean> {
  const rows = await db
    .delete(keptRecords)
    .where(eq(keptRecords.id, id))
    .returning({ id: keptRecords.id });
  return rows.length > 0;
}

/** The nightly clean-up: answered reports and copies sent to NCMEC whose time is over. */
export async function sweepRecords(db: Db, now = new Date()): Promise<void> {
  await db.batch([
    db.delete(reports).where(
      and(
        ne(reports.status, "open"),
        // One answered before the answer's date was written down.
        lt(
          sql`coalesce(${reports.handledAt}, ${reports.createdAt})`,
          yearsFrom(now, -REPORT_YEARS).getTime(),
        ),
        notKept(db, reports.id),
      ),
    ),
    db
      .delete(reportCopies)
      .where(and(lt(reportCopies.keepUntil, now), notKept(db, reportCopies.id))),
  ]);
}
