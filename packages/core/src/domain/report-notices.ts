// Tells Foxing's admins that something waits on /admin/reports: a member's report, or a piece the check held. Run by the
// five-minute job, so every way a report is made is covered without each one saying so.
import { and, eq, gt, inArray, notInArray, or, sql } from "drizzle-orm";
import { insertChunks, type Db } from "../db";
import { CHILD_SAFETY, type ReportTarget } from "../enums";
import { notifications, reportCopies, reports, user } from "../schema";
import { unanswered } from "../repositories/report-copies";
import { DAY_MS } from "../time";

// Far enough back that a report made while the job was failing is still told. Each is told once, by its key, but a child safety
// report is told again every day until an admin answers it: Foxing never erases one unanswered.
const RECENT_MS = 7 * DAY_MS;

// The accounts the live browser tests sign in as (apps/web/scripts/e2e-account.mjs). They post on the live site, so the check
// holds some of what they write: those wait on the reports page like any other, but no admin is told, unless a child is at risk.
const TEST_ACCOUNTS = ["e2e", "e2e-plus", "e2e-b", "e2e-c"].map((name) => `${name}@foxing.app`);

const KINDS: Record<ReportTarget, string> = {
  club_post: "a post in a club",
  club_thread: "a discussion in a club",
  annotation: "a note in a book",
  profile: "a profile",
  book_review: "a book review",
  reader_list: "a reading list",
  ai_answer: "an AI answer",
  read: "a read",
  video_call: "a video call",
  message: "a message",
};

/** The notice carries the kind of thing and nothing that was written or shown in it. */
export async function writeReportNotices(db: Db, adminEmails: string[], nowMs: number) {
  if (adminEmails.length === 0) return 0;
  const since = nowMs - RECENT_MS;
  // Each is named: D1 answers a batch by column name, and two unnamed ones would come back as one.
  const inCopy = (key: string) =>
    sql<string>`json_extract(${reportCopies.record}, ${`$.${key}`})`.as(key);
  const [asked, copied] = await db.batch([
    db
      .select({
        id: reports.id,
        targetType: reports.targetType,
        reason: reports.reason,
        at: reports.createdAt,
      })
      .from(reports)
      .where(
        and(
          eq(reports.status, "open"),
          or(
            eq(reports.reason, CHILD_SAFETY),
            notInArray(
              reports.reporterId,
              db
                .select({ id: user.id })
                .from(user)
                .where(inArray(sql`lower(${user.email})`, TEST_ACCOUNTS)),
            ),
          ),
          or(gt(reports.createdAt, new Date(since)), eq(reports.reason, CHILD_SAFETY)),
        ),
      ),
    // One whose account was deleted first waits as a copy, under the same id.
    db
      .select({
        id: reportCopies.id,
        targetType: inCopy("targetType"),
        reason: inCopy("reason"),
        at: inCopy("reportedAt"),
      })
      .from(reportCopies)
      .where(unanswered),
  ]);
  const open = [...asked, ...copied];
  if (open.length === 0) return 0;
  const admins = await db
    .select({ id: user.id })
    .from(user)
    .where(inArray(sql`lower(${user.email})`, adminEmails));
  const notices = open.flatMap((report) => {
    const urgent = report.reason === CHILD_SAFETY;
    const day = Math.floor((nowMs - Number(report.at)) / DAY_MS);
    const kind = KINDS[report.targetType as ReportTarget] ?? "something a member shared";
    return admins.map((admin) => ({
      userId: admin.id,
      type: urgent ? "report_urgent" : "report_received",
      title: urgent
        ? day > 0
          ? "Still waiting: a child may be at risk"
          : "Urgent: a child may be at risk"
        : "A report came in",
      body: `About ${kind}. Open the reports page to see it.`,
      data: { page: "admin/reports" },
      dedupeKey: `report:${report.id}${urgent && day > 0 ? `:${day}` : ""}`,
    }));
  });
  let written = 0;
  for (const insert of insertChunks(notices, (some) =>
    db.insert(notifications).values(some).onConflictDoNothing().returning({ id: notifications.id }),
  ))
    written += (await insert).length;
  return written;
}
