// A meeting as a calendar file (iCalendar, RFC 5545): what "Add to calendar" downloads and what the meeting's emails carry. The
// same meeting always has the same UID, and each edit raises SEQUENCE, so a calendar that already holds it updates its copy.
import { eq } from "drizzle-orm";
import type { Db } from "../db";
import { bookChapters } from "../schema";
import * as clubsRepo from "../repositories/clubs";
import type { ClubMeeting } from "../repositories/clubs";

const HOUR_MS = 60 * 60 * 1000;

/** 20270107T010000Z */
const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, "");

/** Text values escape backslash, semicolon, comma and line breaks (RFC 5545 3.3.11). */
const text = (value: string) =>
  value
    .replace(/\\/g, "\\\\")
    .replace(/([;,])/g, "\\$1")
    .replace(/\r?\n/g, "\\n");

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
  /** How many times the meeting has been edited. */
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
    // A meeting called off is sent as a cancellation, so the calendar takes it out.
    `METHOD:${meeting.isCancelled ? "CANCEL" : "PUBLISH"}`,
    "BEGIN:VEVENT",
    `UID:meeting-${meeting.id}@foxing.app`,
    `DTSTAMP:${stamp(new Date(nowMs))}`,
    `SEQUENCE:${revision + (meeting.isCancelled ? 1 : 0)}`,
    `DTSTART:${stamp(meeting.meetingDate)}`,
    `DTEND:${stamp(meeting.endDate ?? new Date(meeting.meetingDate.getTime() + HOUR_MS))}`,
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
): Promise<{ readId: string; filename: string; body: string } | null> {
  const meeting = await clubsRepo.getMeetingById(db, meetingId);
  const group = meeting && (await clubsRepo.getClubById(db, meeting.clubId));
  if (!meeting || !group) return null;
  const at = (path: string) => new URL(path, origin).href;
  const [read, chapter] = await Promise.all([
    meeting.readId ? clubsRepo.getClubById(db, meeting.readId) : null,
    meeting.toChapterId
      ? db.select().from(bookChapters).where(eq(bookChapters.id, meeting.toChapterId)).get()
      : null,
  ]);
  return {
    readId: group.id,
    filename: `${group.slug}-meeting.ics`,
    body: calendarText({
      meeting,
      groupName: group.name,
      url: at(`/reads/${group.slug}`),
      revision: meeting.revision,
      reading:
        read && chapter
          ? { chapterTitle: chapter.title, url: at(`/reads/${read.slug}/chapters/${chapter.id}`) }
          : null,
      nowMs,
    }),
  };
}
