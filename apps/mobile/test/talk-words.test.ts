import { clubChanges, clubDraft, clubInputFrom, newClubFrom } from "@foxing/client/club-form";
import {
  meetingDraft,
  meetingFieldsFrom,
  type PollDraft,
  pollInputFrom,
} from "@foxing/client/talk-forms";
import {
  chapterLine,
  meetingAnswers,
  pollBallot,
  pollOutcome,
  pressed,
  progressWords,
  ratingsWords,
  splitMeetings,
  threaded,
} from "@foxing/client/talk-words";
import type * as W from "@foxing/types";
import { describe, expect, it } from "vitest";
import { bookPath } from "../lib/forum-words";
import { passageNotes } from "../lib/passage-notes";

const HOUR = 3_600_000;
const meeting = (m: Partial<W.ReadMeeting>) =>
  ({
    id: "m",
    meetingDate: 10 * HOUR,
    endDate: null,
    isCancelled: false,
    rsvpLimit: null,
    myRsvp: null,
    rsvps: { going: 0, maybe: 0, not_going: 0, waitlisted: 0 },
    ...m,
  }) as W.ReadMeeting;
const poll = (p: Partial<W.ReadPoll>) =>
  ({
    pollType: "single",
    maxChoices: null,
    voteCount: 3,
    result: null,
    options: ["a", "b", "c"].map((id) => ({ id, label: id.toUpperCase() })),
    ...p,
  }) as W.ReadPoll;

describe("meetings", () => {
  it("is over at its end, or two hours in without one; one called off stays until its time has passed", () => {
    const all = [
      meeting({ id: "past", meetingDate: HOUR }),
      meeting({ id: "calledOffPast", meetingDate: HOUR, isCancelled: true }),
      meeting({ id: "long", endDate: 14 * HOUR }),
      meeting({ id: "calledOff", meetingDate: 20 * HOUR, isCancelled: true }),
    ];
    const { upcoming, past } = splitMeetings(all, 13 * HOUR);
    expect(upcoming.map((m) => m.id)).toEqual(["long", "calledOff"]);
    expect(past.map((m) => m.id)).toEqual(["past"]);
  });

  it("names 'going' to a full meeting for what it does, but not to a person who already goes", () => {
    const full = { rsvpLimit: 2, rsvps: { going: 2, maybe: 0, not_going: 0, waitlisted: 0 } };
    expect(meetingAnswers(meeting(full))[0].label).toBe("Join the waiting list");
    expect(meetingAnswers(meeting({ ...full, myRsvp: "going" }))[0].label).toBe("Going");
    expect(meetingAnswers(meeting({ ...full, myRsvp: "waitlisted" }))[0].mine).toBe(true);
  });

  it("refuses a meeting without a date in words, not with a throw", () => {
    expect(typeof meetingFieldsFrom(meetingDraft())).toBe("string");
  });
});

describe("polls", () => {
  it("keeps the order pressed, and takes no more than the ballot holds", () => {
    expect(pressed(["a"], "b", 2)).toEqual(["a", "b"]);
    expect(pressed(["a", "b"], "c", 2)).toEqual(["a", "b"]);
    expect(pressed(["a", "b"], "a", 2)).toEqual(["b"]);
    expect(pollBallot(poll({}))).toBeNull();
    expect(pollBallot(poll({ pollType: "irv" }))?.most).toBe(3);
  });

  it("names a winner, or every choice in a tie", () => {
    const rounds = [{ counts: { a: 2, b: 2, c: 1 }, eliminatedId: null, exhausted: 0 }];
    expect(pollOutcome(poll({ result: { winnerId: "a", isTie: false, rounds } }))?.words).toBe(
      "A won.",
    );
    const tie = pollOutcome(poll({ result: { winnerId: "a", isTie: true, rounds } }));
    expect(tie?.words).toBe("A tie: A and B.");
    expect(tie?.winners.map((o) => o.id)).toEqual(["a", "b"]);
    expect(pollOutcome(poll({ result: { winnerId: null, isTie: false, rounds: [] } }))?.words).toBe(
      "Nobody voted.",
    );
  });

  it("will not send a poll with one choice", () => {
    const draft = {
      title: "Next book",
      kind: "text",
      voting: "single",
      texts: ["Emma", " "],
      closesAt: null,
    } as unknown as PollDraft;
    expect(typeof pollInputFrom(draft, String)).toBe("string");
  });
});

describe("posts, people and ratings", () => {
  it("puts an answer to an answer in the same run, and leaves one whose post is gone on its own", () => {
    const post = (id: string, parentPostId: string | null = null) =>
      ({ id, parentPostId }) as W.ReadPostItem;
    const runs = threaded([post("1"), post("2", "1"), post("3", "2"), post("4", "gone")]);
    expect(runs.map((r) => [r.post.id, r.replies.map((p) => p.id)])).toEqual([
      ["1", ["2", "3"]],
      ["4", []],
    ]);
  });

  it("says nothing of a person who keeps their place to themselves", () => {
    expect(progressWords({} as W.ReadPerson)).toBeNull();
    const progress = { finished: 1, of: 8, stopped: true, again: false };
    expect(progressWords({ progress } as W.ReadPerson)).toBe("1 of 8, stopped reading");
  });

  it("counts what the group did in a chapter only once it is open", () => {
    const chapter = { isOpen: true, finishedCount: 2, waiting: 1 } as W.ReadPageChapter;
    expect(chapterLine(chapter, 4)).toBe("2 of 4 finished · 1 comment waiting");
    expect(chapterLine({ ...chapter, isOpen: false, waiting: 0 }, 4)).toBe("");
  });

  it("does not count the reader's own rating among the covered ones", () => {
    const ratings = { count: 1, shared: true, open: null } as W.ReadRatings;
    expect(ratingsWords(ratings)).toBeNull();
    expect(ratingsWords({ ...ratings, count: 2 })).toContain("1 other reader has");
  });
});

describe("a book club's form", () => {
  const club = { ...clubDraft(), name: "Tuesday" };

  it("leaves empty boxes out of a new club, and clears them on a change", () => {
    expect(newClubFrom(club)).not.toHaveProperty("rules");
    expect(clubInputFrom(club)).toMatchObject({ rules: null, price: null, goalBooks: null });
  });

  it("sends only what changed, so a co-leader's about text goes alone", () => {
    expect(clubChanges({ ...club, about: "Short books." }, club)).toEqual({
      about: "Short books.",
    });
    expect(clubChanges(club, club)).toEqual({});
  });

  it("says what is wrong rather than making dues free", () => {
    expect(clubInputFrom({ ...club, priceKind: "yearly", priceDollars: "five" })).toContain(
      "US dollars",
    );
    expect(clubInputFrom({ ...club, goalBooks: "0" })).toContain("1 to 366");
    expect(clubInputFrom({ ...club, joinQuestions: "1\n2\n3\n4\n5\n6" })).toContain("five");
  });
});

describe("where a book and its notes show", () => {
  it("opens a writer's release itself, since it has no page", () => {
    expect(bookPath({ id: "b1", slug: "emma" })).toBe("/book/emma");
    expect(bookPath({ id: "b1", slug: "rel_abc" })).toBe("/reader/b1");
  });

  it("shows close friends' notes with no read, and the group's only with one", () => {
    const note = (id: string, readId: string | null) =>
      ({ id, readId, parentId: null, locator: {}, body: "x" }) as W.ReadNote;
    const layers = {
      mine: [note("mine", "r1"), note("elsewhere", "r2")],
      leader: [note("leader", "r1")],
      group: [note("group", "r1")],
      friends: [note("friend", null)],
    } as unknown as W.BookNotes;
    expect(passageNotes(layers, null).map((n) => n.id)).toEqual(["friend"]);
    expect(passageNotes(layers, "r1").map((n) => n.id)).toEqual([
      "leader",
      "group",
      "mine",
      "friend",
    ]);
  });
});
