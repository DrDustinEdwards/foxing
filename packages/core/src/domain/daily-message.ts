// The daily message: at each reader's chosen time, one notification that lists every chapter opened since their last one that they
// have not finished, across all their reads and the writers they follow, with the leaders' new notes, a changed schedule and a read about to start folded in.
// Nothing is written when there is nothing to say. It names reads and chapters only, never the text of a note, post or chapter.
import { dayKey } from "@dustinedwards/site-runtime/time";
import type { Db } from "../db";
import * as notificationsRepo from "../repositories/notifications";
import * as todayRepo from "../repositories/today";
import type { SeatChapter, SeatRead } from "../repositories/today";
import { notifications } from "../schema";
import type { NotificationType } from "../enums";
import { dailyMessageDue, dailyTimeLastCame, knownZone } from "./push";

/** How long after a reader's chosen time a run may still write their message: six sweeps, so a missed one costs nothing. */
const DUE_WINDOW_MINUTES = 30;
/** A reader who has never had a daily message is told about the last day only. */
const FIRST_LOOKBACK_MS = 24 * 60 * 60 * 1000;
/** "Starts tomorrow" covers a first chapter opening within this long. */
const STARTING_WITHIN_MS = 24 * 60 * 60 * 1000;

export type DailyParts = {
  /** Chapters opened since the last message and not finished, in read then chapter order. */
  opened: { read: SeatRead; chapter: SeatChapter }[];
  /** Reads whose leaders added notes since the last message. */
  noted: SeatRead[];
  changed: SeatRead[];
  starting: SeatRead[];
};

export type DailyMessage = {
  type: NotificationType;
  title: string;
  body: string | null;
  data: { readId: string; chapterId?: string };
};

const names = (reads: SeatRead[]) => [...new Set(reads.map((r) => r.title))].join(", ");

/** The message for one reader, or null when there is nothing to say. */
export function composeDaily(parts: DailyParts): DailyMessage | null {
  const { opened, noted, changed, starting } = parts;
  const extras = [
    noted.length > 0 ? `New notes from the leader in ${names(noted)}.` : null,
    changed.length > 0 ? `The schedule changed in ${names(changed)}.` : null,
    starting.length > 0 ? `${names(starting)} starts within a day.` : null,
  ].filter((line): line is string => line !== null);

  if (opened.length > 0) {
    const first = opened[0];
    const reads = [...new Set(opened.map((o) => o.read.readId))];
    const title =
      opened.length === 1
        ? `Today in ${first.read.title}: ${first.chapter.title}`
        : reads.length === 1
          ? `${opened.length} chapters are open in ${first.read.title}`
          : `${opened.length} chapters are open in your reads`;
    const list =
      opened.length === 1
        ? []
        : opened.slice(0, 5).map((o) => `${o.read.title}: ${o.chapter.title}`);
    return {
      type: "chapter_open",
      title,
      body: [...list, ...extras].join("\n") || null,
      data: { readId: first.read.readId, chapterId: first.chapter.chapterId },
    };
  }
  const lead = starting[0] ?? noted[0] ?? changed[0];
  if (!lead) return null;
  const type =
    starting.length > 0 ? "read_starting" : noted.length > 0 ? "leader_note" : "read_changed";
  return {
    type,
    title: extras[0],
    body: extras.slice(1).join("\n") || null,
    data: { readId: lead.readId },
  };
}

export type DailyResult = { due: number; written: number };

/** Writes the daily message of every reader whose time has come. The delivery sweep sends it, and holds it through quiet hours. */
export async function writeDailyMessages(db: Db, nowMs: number): Promise<DailyResult> {
  const due = (await todayRepo.dailyReaders(db))
    .map((r) => ({ ...r, timezone: knownZone(r.timezone) }))
    .filter((r) => dailyMessageDue(nowMs, r.timezone, r.prefs, DUE_WINDOW_MINUTES));
  if (due.length === 0) return { due: 0, written: 0 };
  const userIds = due.map((r) => r.userId);
  const [seats, chapters, freed, lastAt] = await Promise.all([
    todayRepo.seatedReads(db, userIds),
    todayRepo.seatChapters(db, userIds),
    todayRepo.followedChapters(db, userIds, nowMs - 7 * FIRST_LOOKBACK_MS, nowMs),
    notificationsRepo.lastDailyAt(db, userIds),
  ]);
  const readIds = [...new Set(seats.map((s) => s.readId))];
  const [notes, changes] = await Promise.all([
    todayRepo.leaderNoteCounts(db, readIds, nowMs),
    todayRepo.readChangesSince(db, userIds, nowMs - 7 * FIRST_LOOKBACK_MS),
  ]);

  let written = 0;
  for (const reader of due) {
    const since = lastAt.get(reader.userId) ?? nowMs - FIRST_LOOKBACK_MS;
    // A read whose bell the reader turned down is left out of their daily message.
    const mine = seats.filter((s) => s.userId === reader.userId && s.notify === "all");
    const parts: DailyParts = { opened: [], noted: [], changed: [], starting: [] };
    for (const read of mine) {
      // A seat taken since the last message hears only of what opened after it was taken.
      const from = Math.max(since, read.joinedAt?.getTime() ?? 0);
      const own = chapters.filter((c) => c.userId === reader.userId && c.readId === read.readId);
      for (const chapter of own) {
        const opens = chapter.opensAt?.getTime() ?? null;
        if (opens !== null && opens > from && opens <= nowMs && !chapter.finishedAt)
          parts.opened.push({ read, chapter });
      }
      if (notes.some((n) => n.readId === read.readId && n.newest.getTime() > from))
        parts.noted.push(read);
      if (
        changes.some(
          (c) => c.userId === reader.userId && c.readId === read.readId && c.at.getTime() > from,
        )
      )
        parts.changed.push(read);
      const firstOpens = own[0]?.opensAt?.getTime() ?? null;
      if (firstOpens !== null && firstOpens > nowMs && firstOpens - nowMs <= STARTING_WITHIN_MS)
        parts.starting.push(read);
    }
    for (const { read, chapter } of freed) {
      const from = Math.max(since, read.joinedAt?.getTime() ?? 0);
      if (read.userId === reader.userId && chapter.opensAt!.getTime() > from && !chapter.finishedAt)
        parts.opened.push({ read, chapter });
    }
    const message = composeDaily(parts);
    if (!message) continue;
    const rows = await db
      .insert(notifications)
      .values({
        userId: reader.userId,
        ...message,
        // One for each coming of the reader's daily time, whatever a second run or a second Worker does, and
        // whichever side of midnight the run falls on.
        dedupeKey: `daily:${dayKey(new Date(dailyTimeLastCame(nowMs, reader.timezone, reader.prefs)), reader.timezone)}`,
        createdAt: new Date(nowMs),
      })
      .onConflictDoNothing()
      .returning({ id: notifications.id });
    written += rows.length;
  }
  return { due: due.length, written };
}

/** Tells a read's leader, once, that a chapter due to open within a day is not ready. It opens when it is, so readers wait on them. */
export async function writeChapterNotReady(db: Db, nowMs: number): Promise<number> {
  const late = await todayRepo.chaptersNotReady(db, nowMs, STARTING_WITHIN_MS);
  let written = 0;
  for (const c of late) {
    const rows = await db
      .insert(notifications)
      .values({
        userId: c.leaderId,
        type: "chapter_not_ready",
        title: `${c.chapterTitle} is not ready`,
        body: `It is due to open in ${c.readTitle} within a day, and opens once it is ready.`,
        data: { readId: c.readId, chapterId: c.chapterId },
        dedupeKey: `not-ready:${c.readId}:${c.chapterId}`,
        createdAt: new Date(nowMs),
      })
      .onConflictDoNothing()
      .returning({ id: notifications.id });
    written += rows.length;
  }
  return written;
}
