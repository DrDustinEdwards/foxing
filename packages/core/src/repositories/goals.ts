// Reading goals, their periods, streaks and reading sessions, all user-scoped.
import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db";
import { readingGoals, readingSessions, readingStreaks, readThroughs } from "../schema";
import { goalPeriodKey } from "../schema/library";
import type { CreateGoalInput, UpdateGoalInput } from "../validators/library";

export type ReadingGoal = typeof readingGoals.$inferSelect;
export type ReadingStreak = typeof readingStreaks.$inferSelect;

/** Sets the goal of a period: a second one for the same period retargets the first. */
export async function setGoal(
  db: Db,
  userId: string,
  input: CreateGoalInput,
): Promise<ReadingGoal> {
  const [row] = await db
    .insert(readingGoals)
    .values({
      userId,
      type: input.type,
      target: input.target,
      periodType: input.periodType,
      year: input.year,
      month: input.periodType === "month" ? input.month : null,
      week: input.periodType === "week" ? input.week : null,
    })
    .onConflictDoUpdate({
      target: [...goalPeriodKey(readingGoals)],
      set: { target: input.target },
    })
    .returning();
  return row;
}

export async function updateGoal(
  db: Db,
  userId: string,
  goalId: string,
  patch: UpdateGoalInput,
): Promise<ReadingGoal | null> {
  const [row] = await db
    .update(readingGoals)
    .set({ target: patch.target })
    .where(and(eq(readingGoals.id, goalId), eq(readingGoals.userId, userId)))
    .returning();
  return row ?? null;
}

export async function deleteGoal(db: Db, userId: string, goalId: string): Promise<boolean> {
  const rows = await db
    .delete(readingGoals)
    .where(and(eq(readingGoals.id, goalId), eq(readingGoals.userId, userId)))
    .returning({ id: readingGoals.id });
  return rows.length > 0;
}

export async function listGoals(db: Db, userId: string): Promise<ReadingGoal[]> {
  return db
    .select()
    .from(readingGoals)
    .where(eq(readingGoals.userId, userId))
    .orderBy(desc(readingGoals.year));
}

/** The instant a local calendar day starts, from its UTC midnight; the UTC midnight itself when there is no zone or Intl does not know it. */
export function localMidnight(dayStartUtc: number, timezone: string | null): number {
  if (!timezone) return dayStartUtc;
  const offset = (at: number): number => {
    try {
      const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-US", {
          timeZone: timezone,
          hourCycle: "h23",
          year: "numeric",
          month: "numeric",
          day: "numeric",
          hour: "numeric",
          minute: "numeric",
        })
          .formatToParts(new Date(at))
          .map((p) => [p.type, Number(p.value)]),
      ) as Record<string, number>;
      const wall = Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!);
      return wall - Math.floor(at / 60_000) * 60_000;
    } catch {
      return 0;
    }
  };
  // Two steps settle a day whose offset changes (a daylight saving switch) between UTC midnight and local midnight.
  const first = dayStartUtc - offset(dayStartUtc);
  return dayStartUtc - offset(first);
}

/** Half-open [start, end) range for a goal period in the reader's timezone, so goal progress counts the same days as streak and stats. */
export function periodRange(
  periodType: string,
  year: number,
  month?: number | null,
  week?: number | null,
  timezone: string | null = null,
): { start: Date; end: Date } {
  const { start, end } = utcPeriodRange(periodType, year, month, week);
  return {
    start: new Date(localMidnight(start.getTime(), timezone)),
    end: new Date(localMidnight(end.getTime(), timezone)),
  };
}

function utcPeriodRange(
  periodType: string,
  year: number,
  month?: number | null,
  week?: number | null,
): { start: Date; end: Date } {
  if (periodType === "month" && month) {
    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month, 1));
    return { start, end };
  }
  if (periodType === "week" && week) {
    // ISO week: week 1 contains the year's first Thursday; weeks start Monday.
    const jan4 = new Date(Date.UTC(year, 0, 4));
    const jan4Dow = (jan4.getUTCDay() + 6) % 7; // 0 = Monday
    const week1Monday = new Date(jan4);
    week1Monday.setUTCDate(jan4.getUTCDate() - jan4Dow);
    const start = new Date(week1Monday);
    start.setUTCDate(week1Monday.getUTCDate() + (week - 1) * 7);
    const end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 7);
    return { start, end };
  }
  return {
    start: new Date(Date.UTC(year, 0, 1)),
    end: new Date(Date.UTC(year + 1, 0, 1)),
  };
}

/** Goals with how many books the reader has finished in each one's period. */
export async function goalsWithProgress(db: Db, userId: string, timezone: string | null) {
  const [goals, finished] = await Promise.all([
    listGoals(db, userId),
    db
      .select({ at: readThroughs.finishedAt })
      .from(readThroughs)
      .where(and(eq(readThroughs.userId, userId), isNotNull(readThroughs.finishedAt))),
  ]);
  return goals.map((goal) => {
    const { start, end } = periodRange(goal.periodType, goal.year, goal.month, goal.week, timezone);
    return { goal, progress: finished.filter(({ at }) => at! >= start && at! < end).length };
  });
}

export async function countFinishedInPeriod(
  db: Db,
  userId: string,
  goal: {
    periodType: string;
    year: number;
    month?: number | null;
    week?: number | null;
  },
  timezone: string | null = null,
): Promise<number> {
  const { start, end } = periodRange(goal.periodType, goal.year, goal.month, goal.week, timezone);
  const rows = await db
    .select({ n: sql<number>`count(*)` })
    .from(readThroughs)
    .where(
      and(
        eq(readThroughs.userId, userId),
        sql`${readThroughs.finishedAt} >= ${start.getTime()} AND ${readThroughs.finishedAt} < ${end.getTime()}`,
      ),
    );
  return Number(rows[0]?.n ?? 0);
}

export async function getStreak(db: Db, userId: string): Promise<ReadingStreak | null> {
  const rows = await db
    .select()
    .from(readingStreaks)
    .where(eq(readingStreaks.userId, userId))
    .limit(1);
  return rows[0] ?? null;
}

/** A reading session and the streak it leaves, in one transaction: a session that is sent again counts its pages once. */
export async function saveSession(
  db: Db,
  session: typeof readingSessions.$inferInsert,
  streak: Pick<ReadingStreak, "currentStreak" | "longestStreak" | "lastReadDate">,
): Promise<void> {
  const pages = session.pagesRead ?? 0;
  const next = { ...streak, updatedAt: new Date() };
  await db.batch([
    db.insert(readingSessions).values(session),
    db
      .insert(readingStreaks)
      .values({ userId: session.userId, ...next, totalPagesRead: pages })
      .onConflictDoUpdate({
        target: readingStreaks.userId,
        set: { ...next, totalPagesRead: sql`${readingStreaks.totalPagesRead} + ${pages}` },
      }),
  ]);
}

export async function listSessionsSince(db: Db, userId: string, sinceMs: number) {
  return db
    .select({
      startedAt: readingSessions.startedAt,
      endedAt: readingSessions.endedAt,
      pagesRead: readingSessions.pagesRead,
    })
    .from(readingSessions)
    .where(and(eq(readingSessions.userId, userId), sql`${readingSessions.startedAt} >= ${sinceMs}`))
    .orderBy(asc(readingSessions.startedAt));
}
