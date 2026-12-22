// What a group's polls and meetings do by the clock, run by the five-minute job: a poll closes itself at its closing time, and a
// meeting reminds its people a week and a day ahead. Each is written once whatever a second run does.
import type { Db } from "../db";
import * as clubsRepo from "../repositories/clubs";
import { notifications } from "../schema";
import { finishPoll } from "./club-polls-meetings";
import { knownZone } from "./push";

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long after a reminder's moment a run may still write it: a missed sweep costs nothing, a late one says nothing stale. */
const LATE_MS = 6 * 60 * 60 * 1000;

const AHEAD = [
  { key: "week", ms: 7 * DAY_MS, says: "is in a week" },
  { key: "day", ms: DAY_MS, says: "is tomorrow" },
] as const;

/** Closes every poll whose closing time has come and tells its group the result. */
export async function closeDuePolls(db: Db, nowMs: number): Promise<number> {
  let closed = 0;
  for (const poll of await clubsRepo.listPollsDue(db, nowMs)) {
    if (await finishPoll(db, poll)) closed += 1;
  }
  return closed;
}

/** "Thursday, January 7 at 7:00 PM", on the reader's own clock. */
function when(date: Date, timeZone: string): string {
  const day = date.toLocaleDateString("en-US", {
    timeZone,
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const time = date.toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
  return `${day} at ${time}`;
}

/**
 * Reminds each seat of a meeting a week before and a day before, unless they said they are not going. A reminder is for a
 * meeting that already stood at that moment: one called for this evening is its own notice.
 */
export async function writeMeetingReminders(db: Db, nowMs: number): Promise<number> {
  let written = 0;
  for (const ahead of AHEAD) {
    const seats = await clubsRepo.listMeetingSeats(
      db,
      nowMs + ahead.ms - LATE_MS,
      nowMs + ahead.ms,
    );
    const due = seats.filter(
      (s) => s.meeting.createdAt.getTime() < s.meeting.meetingDate.getTime() - ahead.ms,
    );
    for (const { meeting, groupName, userId, timezone } of due) {
      const rows = await db
        .insert(notifications)
        .values({
          userId,
          type: "meeting_reminder",
          title: `${meeting.title} ${ahead.says}`,
          body: `${when(meeting.meetingDate, knownZone(timezone))}, ${groupName}`,
          data: { meetingId: meeting.id, clubId: meeting.clubId },
          dedupeKey: `meeting:${meeting.id}:${ahead.key}`,
          createdAt: new Date(nowMs),
        })
        .onConflictDoNothing()
        .returning({ id: notifications.id });
      written += rows.length;
    }
  }
  return written;
}
