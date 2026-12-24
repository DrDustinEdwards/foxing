import { describe, expect, it } from "vitest";
import { chapterIsOpen, isPrivateSlug, withoutClosedChapters } from "../src/domain/read-gate";
import { paceDates, zonedInstant } from "../src/domain/read-schedule";
import { readState } from "../src/domain/reads";

describe("when a chapter is open", () => {
  const published = {
    id: "read",
    currentBookId: "book",
    selfPaced: false,
    publishedAt: new Date(0),
    cancelledAt: null,
    finishedAt: null,
  };
  const now = new Date(1_000_000);
  const later = new Date(now.getTime() + 1);

  it("opens at its time, and only when its text is ready", () => {
    expect(chapterIsOpen(published, { opensAt: now, status: "ready" }, now)).toBe(true);
    expect(chapterIsOpen(published, { opensAt: later, status: "ready" }, now)).toBe(false);
    expect(chapterIsOpen(published, { opensAt: null, status: "ready" }, now)).toBe(false);
    expect(chapterIsOpen(published, { opensAt: new Date(0), status: "draft" }, now)).toBe(false);
  });

  it("a self-paced read opens every ready chapter; a draft opens none", () => {
    const selfPaced = { ...published, selfPaced: true };
    expect(chapterIsOpen(selfPaced, { opensAt: null, status: "ready" }, now)).toBe(true);
    expect(chapterIsOpen(selfPaced, { opensAt: null, status: "draft" }, now)).toBe(false);
    const draft = { ...selfPaced, publishedAt: null };
    expect(chapterIsOpen(draft, { opensAt: new Date(0), status: "ready" }, now)).toBe(false);
  });
});

describe("a private book's files", () => {
  it("only a classic's slug is public", () => {
    expect(isPrivateSlug("pride-and-prejudice")).toBe(false);
    for (const slug of ["u_abc", "r_abc", "x_abc"]) expect(isPrivateSlug(slug)).toBe(true);
  });

  it("takes closed chapters out of the manifest, contents and position list", () => {
    const manifest = {
      metadata: { title: "A Release" },
      readingOrder: [{ href: "ch-one.xhtml" }, { href: "ch-two.xhtml" }],
      resources: [{ href: "style.css" }],
      toc: [
        { href: "ch-one.xhtml", title: "One", children: [{ href: "ch-two.xhtml#a", title: "A" }] },
        { href: "ch-two.xhtml", title: "Two" },
      ],
    };
    const open = (path: string) => path !== "ch-two.xhtml";
    expect(withoutClosedChapters(manifest, open)).toEqual({
      metadata: { title: "A Release" },
      readingOrder: [{ href: "ch-one.xhtml" }],
      resources: [{ href: "style.css" }],
      toc: [{ href: "ch-one.xhtml", title: "One", children: [] }],
    });
    expect(JSON.stringify(withoutClosedChapters(manifest, () => false))).not.toContain("ch-");
  });
});

describe("a read's state, worked out from its dates", () => {
  const day = 86_400_000;
  const base = {
    publishedAt: new Date(0),
    finishedAt: null,
    cancelledAt: null,
    selfPaced: false,
    isWriter: false,
  };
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

  it("a writer's page never finishes by its dates", () => {
    expect(readState({ ...base, isWriter: true }, span, 99 * day)).toBe("running");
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
