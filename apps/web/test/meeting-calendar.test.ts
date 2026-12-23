import { meetingCalendar } from "@foxing/core";
import { describe, expect, it } from "vitest";

// 2027-01-06 18:00 UTC.
const NOW = Date.UTC(2027, 0, 6, 18);

describe("a meeting as a calendar file", () => {
  const meeting = {
    id: "m1",
    title: "Chapter 12; wine, cheese",
    description: "Bring a question.\nRead to the end of chapter 12.",
    meetingDate: new Date(Date.UTC(2027, 0, 8, 1)),
    endDate: null as Date | null,
    locationName: "The Blue Door",
    locationAddress: "12 Elm Street, Waco",
    locationUrl: null,
    isCancelled: false,
  };
  const file = (over: Partial<typeof meeting> = {}, revision = 0) =>
    meetingCalendar.calendarText({
      meeting: { ...meeting, ...over },
      groupName: "Thursday readers",
      url: "https://foxing.app/reads/g1",
      revision,
      nowMs: NOW,
    });

  it("is one event in UTC with escaped text, an hour long when no end is given", () => {
    const lines = file().split("\r\n");
    expect(lines.slice(0, 4)).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Foxing//Meetings//EN",
      "BEGIN:VEVENT",
    ]);
    expect(lines).toEqual(
      expect.arrayContaining([
        "UID:meeting-m1@foxing.app",
        "DTSTAMP:20270106T180000Z",
        "SEQUENCE:0",
        "DTSTART:20270108T010000Z",
        "DTEND:20270108T020000Z",
        "SUMMARY:Chapter 12\\; wine\\, cheese (Thursday readers)",
        "LOCATION:The Blue Door\\, 12 Elm Street\\, Waco",
        "STATUS:CONFIRMED",
      ]),
    );
    expect(file().endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n")).toBe(true);
  });

  it("carries the reading, with the chapter's address", () => {
    const text = meetingCalendar
      .calendarText({
        meeting,
        groupName: "Thursday readers",
        url: "https://foxing.app/reads/g1",
        revision: 0,
        reading: { chapterTitle: "Chapter 12", url: "https://foxing.app/reads/emma/chapters/c12" },
        nowMs: NOW,
      })
      .replace(/\r\n /g, "");
    expect(text).toContain(
      "DESCRIPTION:Read to the end of Chapter 12: https://foxing.app/reads/emma/chapters/c12\\n\\nBring a question.",
    );
  });

  it("lets no typed text start a line of its own, and never ends before it starts", () => {
    const text = file({
      title: "Tea\rATTENDEE:mailto:x@example.com",
      endDate: new Date(Date.UTC(2027, 0, 7)),
    });
    expect(text).not.toMatch(/\r\nATTENDEE/);
    expect(text).not.toMatch(/\r(?!\n)/);
    expect(text).toContain("DTEND:20270108T020000Z");
  });

  it("folds a long line at 75 bytes and keeps every character", () => {
    const text = file({ description: "é".repeat(120) });
    const lines = text.split("\r\n");
    expect(lines.every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(text.replace(/\r\n /g, "")).toContain("é".repeat(120));
  });

  it("an edit raises the sequence, and calling it off cancels it in the calendar", () => {
    expect(file({}, 3)).toContain("\r\nSEQUENCE:3\r\n");
    // Calling it off is itself a change, so the meeting comes with its revision already raised.
    const off = file({ isCancelled: true }, 4);
    expect(off).toContain("\r\nSEQUENCE:4\r\n");
    expect(off).toContain("\r\nSTATUS:CANCELLED\r\n");
  });
});
