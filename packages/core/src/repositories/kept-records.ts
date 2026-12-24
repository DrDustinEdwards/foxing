// What the nightly clean-up erases once its time is over, and what an admin has told it to leave (schema/social.ts keptRecords).
import { and, asc, eq, isNotNull, lt, ne, notInArray, or, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Db } from "../db";
import { keptRecords, orderPayments, orders, reportCopies, reports } from "../schema";

/** The id under which every school billing contact is kept. */
const PAYERS = "payers";

/** Reports go this long after their answer; a school's billing contact this long after its last payment, for tax records. */
const REPORT_YEARS = 1;
const PAYER_YEARS = 5;

export function yearsFrom(from: Date, years: number): Date {
  const at = new Date(from);
  at.setUTCFullYear(at.getUTCFullYear() + years);
  return at;
}

/** Not among the records an admin keeps. */
export const notKept = (db: Db, id: SQLiteColumn) =>
  notInArray(id, db.select({ id: keptRecords.id }).from(keptRecords));

export const listKept = (db: Db) =>
  db.select().from(keptRecords).orderBy(asc(keptRecords.createdAt));

/** False when there is no such report. */
export async function keep(db: Db, id: string): Promise<boolean> {
  if (id !== PAYERS) {
    const [[report], [copy]] = await db.batch([
      db.select({ id: reports.id }).from(reports).where(eq(reports.id, id)),
      db.select({ id: reportCopies.id }).from(reportCopies).where(eq(reportCopies.id, id)),
    ]);
    if (!report && !copy) return false;
  }
  await db.insert(keptRecords).values({ id }).onConflictDoNothing();
  return true;
}

export async function letGo(db: Db, id: string): Promise<boolean> {
  const rows = await db
    .delete(keptRecords)
    .where(eq(keptRecords.id, id))
    .returning({ id: keptRecords.id });
  return rows.length > 0;
}

/** The nightly clean-up: answered reports, copies sent to NCMEC and school billing contacts whose time is over. */
export async function sweepRecords(db: Db, now = new Date()): Promise<void> {
  const lastPaid = sql`coalesce((SELECT max(${orderPayments.paidAt}) FROM ${orderPayments} WHERE ${orderPayments.orderId} = ${orders.id}), ${orders.createdAt})`;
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
    db
      .update(orders)
      .set({ payerName: null, payerEmail: null })
      .where(
        and(
          or(isNotNull(orders.payerName), isNotNull(orders.payerEmail)),
          lt(lastPaid, yearsFrom(now, -PAYER_YEARS).getTime()),
          sql`NOT EXISTS (SELECT 1 FROM ${keptRecords} WHERE ${eq(keptRecords.id, PAYERS)})`,
        ),
      ),
  ]);
}
