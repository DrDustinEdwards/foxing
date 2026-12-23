import { expect, test } from "vitest";
import { averageSpeed, closeStretch, resume, startTally, turnPage } from "../src/reading-tally";

const MIN = 60_000;

test("a page read to its end counts, with its speed", () => {
  let tally = turnPage(startTally(0), MIN, 200, false);
  // The first page's words were not known.
  expect([tally.pagesRead, averageSpeed(tally)]).toEqual([1, null]);
  tally = turnPage(tally, 2 * MIN, 300, false);
  expect([tally.pagesRead, averageSpeed(tally)]).toEqual([2, 200]);
});

test("a jump is not a page read, and the page left has no speed", () => {
  const tally = turnPage(turnPage(startTally(0), MIN, 200, false), 2 * MIN, 250, true);
  expect([tally.pagesRead, averageSpeed(tally), tally.pageWords]).toEqual([1, null, 250]);
});

test("a chapter whose words are not known yet does not use the last one's", () => {
  const tally = turnPage(turnPage(startTally(0), MIN, 200, false), 2 * MIN, 0, false);
  expect(averageSpeed(turnPage(tally, 3 * MIN, 200, false))).toBe(200);
});

test("time away from the app is not reading time", () => {
  const away = resume(turnPage(startTally(0), MIN, 200, false), 9 * MIN);
  expect(averageSpeed(turnPage(away, 10 * MIN, 200, false))).toBe(200);
});

test("a stretch with no page turned goes on, and one with pages is logged and starts again", () => {
  const start = startTally(0);
  expect(closeStretch(start, 5 * MIN)).toEqual({ session: null, tally: start });
  const { session, tally } = closeStretch(turnPage(start, 6 * MIN, 200, false), 10 * MIN);
  expect(session).toEqual({
    startedAt: 0,
    endedAt: 10 * MIN,
    pagesRead: 1,
    avgWpm: null,
    lastWpm: null,
  });
  expect([tally.startedAt, tally.pagesRead, tally.pageWords]).toEqual([10 * MIN, 0, 200]);
});

test("a book left open is not being read: the stretch starts again at the next turn", () => {
  const night = 8 * 60 * MIN;
  const { tally } = closeStretch(turnPage(startTally(0), MIN, 200, false), 5 * MIN);
  const back = turnPage(tally, night, 200, false);
  expect([back.startedAt, back.pagesRead, back.speeds]).toEqual([night, 1, []]);
});

test("a stretch closed by a computer waking up ends soon after its last page", () => {
  const { session, tally } = closeStretch(turnPage(startTally(0), MIN, 200, false), 480 * MIN);
  expect(session?.endedAt).toBe(11 * MIN);
  expect(tally.startedAt).toBe(480 * MIN);
});
