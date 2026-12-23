// Tells Foxing's admins that something waits on /admin/reports: a member's report, or a piece the check held. Run by the
// five-minute job, so every way a report is made is covered without each one saying so.
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db";
import { notifications, reportCopies, reports, user } from "../schema";

// Far enough back that a report made while the job was failing is still told; each is told once, by its key.
const RECENT_MS = 7 * 24 * 60 * 60 * 1000;

const KINDS: Record<string, string> = {
  club_post: "a post in a club",
  club_thread: "a discussion in a club",
  discussion: "a discussion",
  annotation: "a note in a book",
  book_review: "a book review",
  message: "a message",
};

/** The notice carries the kind of thing and nothing that was written or shown in it. */
export async function writeReportNotices(db: Db, adminEmails: string[], nowMs: number) {
  if (adminEmails.length === 0) return 0;
  const since = nowMs - RECENT_MS;
  const inCopy = (key: string) => sql<string>`json_extract(${reportCopies.record}, ${`$.${key}`})`;
  const [asked, copied] = await db.batch([
    db
      .select({ id: reports.id, targetType: reports.targetType, reason: reports.reason })
      .from(reports)
      .where(and(eq(reports.status, "open"), gt(reports.createdAt, new Date(since)))),
    // One whose account was deleted first waits as a copy, under the same id.
    db
      .select({ id: reportCopies.id, targetType: inCopy("targetType"), reason: inCopy("reason") })
      .from(reportCopies)
      .where(and(isNull(reportCopies.sentAt), sql`${inCopy("reportedAt")} > ${since}`)),
  ]);
  const open = [...asked, ...copied];
  if (open.length === 0) return 0;
  const admins = await db
    .select({ id: user.id })
    .from(user)
    .where(inArray(sql`lower(${user.email})`, adminEmails));
  let written = 0;
  for (const report of open) {
    const urgent = report.reason === "child_safety";
    const kind = KINDS[report.targetType] ?? "something a member shared";
    for (const admin of admins) {
      const rows = await db
        .insert(notifications)
        .values({
          userId: admin.id,
          type: urgent ? "report_urgent" : "report_received",
          title: urgent ? "Urgent: a child may be at risk" : "A report came in",
          body: `About ${kind}. Open the reports page to see it.`,
          data: { page: "admin/reports" },
          dedupeKey: `report:${report.id}`,
        })
        .onConflictDoNothing()
        .returning({ id: notifications.id });
      written += rows.length;
    }
  }
  return written;
}
