import { describe, expect, it } from "vitest";
import {
  chapterGate,
  chapterIsOpen,
  isPrivateSlug,
  releaseFileChapter,
  releaseFileOpen,
  withoutClosedChapters,
} from "../src/domain/read-gate";
import { paceDates, zonedInstant } from "../src/domain/read-schedule";
import { readState } from "../src/domain/reads";

const seat = {
  leads: false,
  seated: true,
  open: true,
  finished: false,
  revealed: false,
  publicText: false,
};

describe("the gate's four answers", () => {
  it("leaders see and write everywhere, open or not", () => {
    expect(chapterGate({ ...seat, leads: true, open: false })).toEqual({
      text: true,
      guidance: true,
      group: true,
      write: true,
    });
  });

  it("a seat gets nothing of a chapter that has not opened, but a classic's text is public", () => {
    const closed = { text: false, guidance: false, group: false, write: false };
    expect(chapterGate({ ...seat, open: false })).toEqual(closed);
    expect(chapterGate({ ...seat, open: false, publicText: true })).toEqual({
      ...closed,
      text: true,
    });
  });

  it("an open chapter shows text and guidance; the group's talk waits for finished or revealed", () => {
    const open = { text: true, guidance: true, group: false, write: true };
    expect(chapterGate(seat)).toEqual(open);
    expect(chapterGate({ ...seat, finished: true })).toEqual({ ...open, group: true });
    expect(chapterGate({ ...seat, revealed: true })).toEqual({ ...open, group: true });
  });

  it("a muted seat reads and does not write", () => {
    expect(chapterGate({ ...seat, finished: true, muted: true }).write).toBe(false);
  });

  it("no seat: nothing, even of a finished chapter", () => {
    expect(chapterGate({ ...seat, seated: false, finished: true })).toEqual({
      text: false,
      guidance: false,
      group: false,
      write: false,
    });
  });
});

describe("when a chapter is open", () => {
  const published = { selfPaced: false, publishedAt: new Date(0) };
  const now = 1_000_000;

  it("opens at its time, and only when its text is ready", () => {
    expect(chapterIsOpen({ opensAt: new Date(now), status: "ready" }, published, now)).toBe(true);
    expect(chapterIsOpen({ opensAt: new Date(now + 1), status: "ready" }, published, now)).toBe(
      false,
    );
    expect(chapterIsOpen({ opensAt: null, status: "ready" }, published, now)).toBe(false);
    expect(chapterIsOpen({ opensAt: new Date(0), status: "draft" }, published, now)).toBe(false);
  });

  it("a self-paced read opens every ready chapter; a draft opens none", () => {
    const selfPaced = { ...published, selfPaced: true };
    expect(chapterIsOpen({ opensAt: null, status: "ready" }, selfPaced, now)).toBe(true);
    expect(chapterIsOpen({ opensAt: null, status: "draft" }, selfPaced, now)).toBe(false);
    const draft = { selfPaced: true, publishedAt: null };
    expect(chapterIsOpen({ opensAt: new Date(0), status: "ready" }, draft, now)).toBe(false);
  });
});

describe("a release's files", () => {
  it("only a catalog slug is public", () => {
    expect(isPrivateSlug("pride-and-prejudice")).toBe(false);
    for (const slug of ["u_abc", "r_abc", "x_abc"]) expect(isPrivateSlug(slug)).toBe(true);
  });

  it("names the chapter a file belongs to", () => {
    expect(releaseFileChapter("ch-abc123.xhtml")).toBe("abc123");
    expect(releaseFileChapter("text/ch-abc123.xhtml")).toBe("abc123");
    expect(releaseFileChapter("style.css")).toBeNull();
    expect(releaseFileChapter("ch-abc123.xhtml.bak")).toBeNull();
  });

  it("gives a chapter's file only when the chapter is open", () => {
    expect(releaseFileOpen("ch-one.xhtml", ["one"])).toBe(true);
    expect(releaseFileOpen("ch-two.xhtml#top", ["one"])).toBe(false);
    expect(releaseFileOpen("ch-two.xhtml", "all")).toBe(true);
    expect(releaseFileOpen("cover.png", [])).toBe(true);
  });

  it("takes closed chapters out of the manifest, contents and position list", () => {
    const manifest = {
      metadata: { title: "A Release" },
      readingOrder: [{ href: "ch-one.xhtml" }, { href: "ch-two.xhtml" }],
      toc: [
        { href: "ch-one.xhtml", title: "One", children: [{ href: "ch-two.xhtml#a", title: "A" }] },
        { href: "ch-two.xhtml", title: "Two" },
      ],
    };
    expect(withoutClosedChapters(manifest, ["one"])).toEqual({
      metadata: { title: "A Release" },
      readingOrder: [{ href: "ch-one.xhtml" }],
      toc: [{ href: "ch-one.xhtml", title: "One", children: [] }],
    });
    expect(withoutClosedChapters(manifest, "all")).toBe(manifest);
    expect(JSON.stringify(withoutClosedChapters(manifest, []))).not.toContain("ch-");
  });
});

describe("a read's state, worked out from its dates", () => {
  const day = 86_400_000;
  const base = { publishedAt: new Date(0), finishedAt: null, cancelledAt: null, selfPaced: false };
  const span = { first: new Date(10 * day), last: new Date(20 * day), count: 3, dated: 3 };

  it("draft, open, running, finished, canceled", () => {
    expect(readState({ ...base, publishedAt: null }, span, 0)).toBe("draft");
    expect(readState(base, span, 9 * day)).toBe("open");
    expect(readState(base, span, 10 * day)).toBe("running");
    expect(readState({ ...base, finishedAt: new Date(15 * day) }, span, 16 * day)).toBe("finished");
    expect(readState({ ...base, cancelledAt: new Date(1) }, span, 16 * day)).toBe("cancelled"); // codespell:ignore
  });

  it("a scheduled read finishes 14 days after its last chapter opens; a self-paced one runs", () => {
    expect(readState(base, span, 34 * day - 1)).toBe("running");
    expect(readState(base, span, 34 * day)).toBe("finished");
    expect(readState({ ...base, selfPaced: true }, undefined, 99 * day)).toBe("running");
  });

  it("a read with a chapter that has no date never finishes by itself", () => {
    expect(readState(base, { ...span, count: 4 }, 99 * day)).toBe("running");
  });
});

describe("dates by pace", () => {
  it("names the instant of a wall-clock time in the read's zone, across a clock change", () => {
    expect(zonedInstant("2027-01-15", "06:00", "America/Chicago").toISOString()).toBe(
      "2027-01-15T12:00:00.000Z",
    );
    expect(zonedInstant("2027-07-15", "06:00", "America/Chicago").toISOString()).toBe(
      "2027-07-15T11:00:00.000Z",
    );
    expect(zonedInstant("2027-03-14", "06:00", "America/Chicago").toISOString()).toBe(
      "2027-03-14T11:00:00.000Z",
    );
  });

  it("opens the pace's chapters on its weekdays from the start date", () => {
    // 2027-01-04 is a Monday.
    const dates = paceDates(5, {
      startsOn: "2027-01-04",
      openTime: "06:00",
      timezone: "UTC",
      pace: { chaptersPerOpening: 2, weekdays: [1, 4] },
    });
    expect(dates.map((d) => d.toISOString().slice(0, 16))).toEqual([
      "2027-01-04T06:00",
      "2027-01-04T06:00",
      "2027-01-07T06:00",
      "2027-01-07T06:00",
      "2027-01-11T06:00",
    ]);
  });

  it("needs a start date", () => {
    expect(() =>
      paceDates(1, { startsOn: null, openTime: "06:00", timezone: "UTC", pace: null }),
    ).toThrow(/start date/);
  });
});
