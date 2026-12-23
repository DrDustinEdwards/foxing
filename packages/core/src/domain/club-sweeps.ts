// What a group's polls and meetings do by the clock, run by the five-minute job: a poll closes itself at its closing time, and a
// meeting reminds its people a week and a day ahead. Each is written once whatever a second run does.
import { insertChunks, type Db } from "../db";
import * as clubsRepo from "../repositories/clubs";
import { notifications } from "../schema";
import { DAY_MS } from "../time";
import { finishPoll } from "./club-polls";
import { bellAllows, knownZone } from "./push";
import { dayOf } from "./read-schedule";
import { each } from "./settle";

/** How long after a reminder's moment a run may still write it: a missed sweep costs nothing, a late one says nothing stale. */
const LATE_MS = 6 * 60 * 60 * 1000;

const AHEAD = [
  { key: "week", ms: 7 * DAY_MS },
  { key: "day", ms: DAY_MS },
] as const;

/**
 * Closes every poll whose closing time came in the last day and tells its group the result. An older one nobody closed stays as
 * it is: it has long taken no votes, and its group is not told now of a poll from months ago.
 */
export async function closeDuePolls(db: Db, nowMs: number, bucket?: R2Bucket): Promise<number> {
  let closed = 0;
  const due = await clubsRepo.listPollsDue(db, nowMs - DAY_MS, nowMs);
  await each(
    "poll_close",
    due,
    (poll) => poll.id,
    async (poll) => {
      if (await finishPoll(db, poll, bucket)) closed += 1;
    },
  );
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

/** "is today", "is tomorrow" or "is in a week", by the reader's own calendar. */
function says(key: "week" | "day", meetingDate: Date, nowMs: number, timeZone: string): string {
  if (key === "week") return "is in a week";
  return dayOf(meetingDate, timeZone) === dayOf(new Date(nowMs), timeZone)
    ? "is today"
    : "is tomorrow";
}

/**
 * Reminds each seat of a meeting a week before and a day before, unless they said they are not going or turned the group's bell
 * down. A reminder is for a meeting that already stood at that moment: one called for this evening is its own notice.
 */
export async function writeMeetingReminders(db: Db, nowMs: number): Promise<number> {
  let written = 0;
  for (const ahead of AHEAD) {
    const seats = await clubsRepo.listMeetingSeats(
      db,
      nowMs + ahead.ms - LATE_MS,
      nowMs + ahead.ms,
      `:${ahead.key}`,
    );
    const rows = seats
      .filter(
        (s) =>
          bellAllows("meeting_reminder", s.notify) &&
          s.meeting.createdAt.getTime() < s.meeting.meetingDate.getTime() - ahead.ms,
      )
      .map(({ meeting, groupName, userId, timezone }) => {
        const zone = knownZone(timezone);
        return {
          userId,
          type: "meeting_reminder" as const,
          title: `${meeting.title} ${says(ahead.key, meeting.meetingDate, nowMs, zone)}`,
          body: `${when(meeting.meetingDate, zone)}, ${groupName}`,
          data: { meetingId: meeting.id, clubId: meeting.clubId },
          dedupeKey: `meeting:${meeting.id}:${ahead.key}:${meeting.meetingDate.getTime()}`,
          createdAt: new Date(nowMs),
        };
      });
    for (const insert of insertChunks(rows, (some) =>
      db
        .insert(notifications)
        .values(some)
        .onConflictDoNothing()
        .returning({ id: notifications.id }),
    ))
      written += (await insert).length;
  }
  return written;
}
