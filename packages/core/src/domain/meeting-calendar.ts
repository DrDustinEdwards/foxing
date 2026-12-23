// A meeting as a calendar file (iCalendar, RFC 5545): what "Add to calendar" downloads and what the meeting's emails carry. The
// same meeting always has the same UID, and each change raises SEQUENCE, so a calendar that already holds it updates its copy. It
// is a plain file to import, with no METHOD: an invitation or a cancellation would need an organizer's address (RFC 5546).
import { eq } from "drizzle-orm";
import type { Db } from "../db";
import { bookChapters } from "../schema";
import * as clubsRepo from "../repositories/clubs";
import type { ClubMeeting } from "../repositories/clubs";
import { clubPage } from "./checkout";

const HOUR_MS = 60 * 60 * 1000;

/** 20270107T010000Z */
const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, "");

/**
 * Text values escape backslash, semicolon, comma and line breaks (RFC 5545 3.3.11). Other control characters are dropped: a bare
 * carriage return would start a new line in some readers.
 */
const text = (value: string) =>
  value
    .replace(/\r\n?/g, "\n")
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/([;,])/g, "\\$1")
    .replace(/\n/g, "\\n");

/** A line is at most 75 octets; a longer one continues on lines that begin with a space (RFC 5545 3.1). */
function fold(line: string): string {
  const bytes = new TextEncoder();
  const out: string[] = [];
  let part = "";
  let room = 75;
  for (const char of line) {
    const size = bytes.encode(char).length;
    if (size > room) {
      out.push(part);
      part = " ";
      room = 74;
    }
    part += char;
    room -= size;
  }
  out.push(part);
  return out.join("\r\n");
}

type Meeting = Pick<
  ClubMeeting,
  | "id"
  | "title"
  | "description"
  | "meetingDate"
  | "endDate"
  | "locationName"
  | "locationAddress"
  | "locationUrl"
  | "isCancelled"
>;

export type MeetingCalendar = {
  meeting: Meeting;
  groupName: string;
  /** The meeting's group on Foxing, a full address. */
  url: string;
  /** How many times the meeting has been changed; calling it off is a change. */
  revision: number;
  /** What to have read by then: "Read to the end of Chapter 12", with that chapter's address. */
  reading?: { chapterTitle: string; url: string } | null;
  nowMs: number;
};

export function calendarText({
  meeting,
  groupName,
  url,
  revision,
  reading,
  nowMs,
}: MeetingCalendar): string {
  // An hour when no end is given, or the end given is not after the start.
  const end =
    meeting.endDate && meeting.endDate > meeting.meetingDate
      ? meeting.endDate
      : new Date(meeting.meetingDate.getTime() + HOUR_MS);
  const place = [meeting.locationName, meeting.locationAddress].filter(Boolean).join(", ");
  const about = [
    reading && `Read to the end of ${reading.chapterTitle}: ${reading.url}`,
    meeting.description,
    meeting.locationUrl && `Join: ${meeting.locationUrl}`,
    url,
  ]
    .filter(Boolean)
    .join("\n\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Foxing//Meetings//EN",
    "BEGIN:VEVENT",
    `UID:meeting-${meeting.id}@foxing.app`,
    `DTSTAMP:${stamp(new Date(nowMs))}`,
    `SEQUENCE:${revision}`,
    `DTSTART:${stamp(meeting.meetingDate)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${text(`${meeting.title} (${groupName})`)}`,
    `DESCRIPTION:${text(about)}`,
    ...(place || meeting.locationUrl
      ? [`LOCATION:${text(place || (meeting.locationUrl as string))}`]
      : []),
    `URL:${url}`,
    `STATUS:${meeting.isCancelled ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

/** The file for one meeting, or null when there is no such meeting. Who may have it is the caller's to decide. */
export async function meetingCalendarFile(
  db: Db,
  meetingId: string,
  origin: string,
  nowMs: number,
): Promise<{ readId: string; filename: string; body: string; isCancelled: boolean } | null> {
  const meeting = await clubsRepo.getMeetingById(db, meetingId);
  const group = meeting && (await clubsRepo.getClubById(db, meeting.clubId));
  if (!meeting || !group) return null;
  const at = (path: string) => new URL(path, origin).href;
  const [page, read, chapter] = await Promise.all([
    clubPage(db, new URL(origin).origin, group),
    meeting.readId ? clubsRepo.getClubById(db, meeting.readId) : null,
    meeting.toChapterId
      ? db.select().from(bookChapters).where(eq(bookChapters.id, meeting.toChapterId)).get()
      : null,
  ]);
  return {
    readId: group.id,
    isCancelled: meeting.isCancelled,
    filename: `${group.slug ?? group.id}-meeting.ics`,
    body: calendarText({
      meeting,
      groupName: group.name,
      url: page,
      revision: meeting.revision,
      reading:
        read && chapter
          ? {
              chapterTitle: chapter.title,
              url: at(`/reads/${read.slug ?? read.id}/chapters/${chapter.id}`),
            }
          : null,
      nowMs,
    }),
  };
}
