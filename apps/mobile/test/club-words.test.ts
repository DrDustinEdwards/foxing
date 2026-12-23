import type * as W from "@foxing/types";
import { describe, expect, it } from "vitest";
import {
  clubPath,
  clubRow,
  isClubRow,
  joinLanding,
  memberCount,
  readRow,
  startedReadPath,
} from "../lib/club-words";
import { bookClubUrl } from "../lib/web-url";

const book = { id: "b1", slug: "emma", title: "Emma", author: "Jane Austen", coverUrl: "e.jpg" };
const read = (over: Partial<W.ReadCard> = {}) =>
  ({
    id: "r1",
    title: "Emma in May",
    coverUrl: null,
    state: "running",
    leader: null,
    book,
    seatsTaken: 2,
    price: null,
    adultsOnly: false,
    club: null,
    ...over,
  }) as W.ReadCard;
const club = (over: Partial<W.BookClubCard> = {}) =>
  ({
    id: "c1",
    slug: "owls",
    name: "Night Owls",
    coverUrl: null,
    memberCount: 3,
    reading: [],
    ...over,
  }) as W.BookClubCard;

describe("clubRow", () => {
  it("says what the club reads now and how many are in it", () => {
    const row = clubRow(club({ reading: [read(), read({ id: "r0" })] }));
    expect(row).toMatchObject({
      title: "Night Owls",
      book: "Emma",
      line: "3 members",
      coverUrl: "e.jpg",
      href: "/clubs/c1",
    });
  });

  it("says a club with nothing open is between books", () => {
    expect(clubRow(club({ memberCount: 1 }))).toMatchObject({
      book: "Between books",
      line: "1 member",
      coverUrl: null,
    });
  });
});

describe("clubRow for a club the reader asked to join", () => {
  it("says so", () => {
    const asked = { ...club({ memberCount: 3 }), seat: { role: "member", status: "requested" } };
    expect(clubRow(asked as W.MyBookClubCard).line).toBe("3 members · Asked to join");
  });
});

describe("readRow", () => {
  it("leaves the price out where it may not be shown", () => {
    expect(readRow(read(), null).line).toBe("Led by A reader · Reading now · 2 readers");
    expect(readRow(read(), "Free").line).toBe("Led by A reader · Reading now · 2 readers · Free");
    expect(readRow(read(), "Free").href).toBe("/reads/r1");
    const paid = read({ price: { cents: 500, currency: "usd", kind: "once" } });
    expect(readRow(paid, null).line).toBe("Led by A reader · Reading now · 2 readers");
  });
});

describe("isClubRow and joinLanding", () => {
  const clubPreview = { read: read({ id: "c1", book: null }), chapters: [] };
  const readPreview = { read: read(), chapters: [{ chapterId: "ch1" }] as W.PublicReadChapter[] };

  it("opens the club's page for a club's code and the read's for a read's", () => {
    expect(joinLanding(clubPreview, "AB C")).toBe("/clubs/c1?code=AB%20C");
    expect(joinLanding(readPreview, "ABC")).toBe("/reads/r1?code=ABC");
  });

  it("does not take a read for a club", () => {
    expect(isClubRow(clubPreview)).toBe(true);
    // A leader's draft with no book yet.
    expect(isClubRow({ read: { book: null, club: null, publishedAt: null }, chapters: [] })).toBe(
      false,
    );
    // A club's own read.
    const ref = { id: "c1", slug: null, name: "Night Owls" };
    expect(isClubRow({ read: { book: null, club: ref }, chapters: [] })).toBe(false);
    expect(isClubRow(readPreview)).toBe(false);
  });
});

describe("paths and addresses", () => {
  it("opens a published pick as a read and a dated one on its lead screen", () => {
    expect(startedReadPath({ id: "r1", publishedAt: 5 })).toBe("/reads/r1");
    expect(startedReadPath({ id: "r1", publishedAt: null })).toBe("/reads/r1/lead");
  });

  it("gives a club's page, with the code when there is one", () => {
    expect(clubPath("c1")).toBe("/clubs/c1");
    expect(clubPath("c1", "ABC")).toBe("/clubs/c1?code=ABC");
  });

  it("shares a club by its slug, or its id without one", () => {
    expect(bookClubUrl(club())).toBe("foxing.app/clubs/owls");
    expect(bookClubUrl({ id: "c1" })).toBe("foxing.app/clubs/c1");
  });

  it("counts members", () => {
    expect(memberCount(1)).toBe("1 member");
    expect(memberCount(0)).toBe("0 members");
  });
});
