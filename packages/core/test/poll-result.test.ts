import { describe, expect, it } from "vitest";
import {
  computeIrv,
  computePlurality,
  firstPreferenceTallies,
  resultOf,
  talliesOf,
} from "../src/domain/poll-result";

const OPTS = ["a", "b", "c"];

describe("firstPreferenceTallies", () => {
  it("counts each ballot's first surviving option", () => {
    const t = firstPreferenceTallies(OPTS, [["a"], ["a"], ["b"], ["c", "a"]]);
    expect(t).toEqual({ a: 2, b: 1, c: 1 });
  });

  it("ignores unknown option ids", () => {
    const t = firstPreferenceTallies(OPTS, [["z", "b"], ["x"]]);
    expect(t).toEqual({ a: 0, b: 1, c: 0 });
  });
});

describe("computePlurality (single-choice)", () => {
  it("picks the option with the most first choices", () => {
    const r = computePlurality(OPTS, [["a"], ["a"], ["b"]]);
    expect(r.winnerId).toBe("a");
    expect(r.isTie).toBe(false);
    expect(r.finalCounts).toEqual({ a: 2, b: 1, c: 0 });
  });

  it("flags a tie and breaks it deterministically by option order", () => {
    const r = computePlurality(OPTS, [["b"], ["c"]]);
    expect(r.isTie).toBe(true);
    expect(r.winnerId).toBe("b"); // earliest in option order among the tied
  });

  it("returns no winner when there are no ballots", () => {
    const r = computePlurality(OPTS, []);
    expect(r.winnerId).toBeNull();
  });
});

describe("computeIrv", () => {
  it("declares a first-round winner on an outright majority", () => {
    const r = computeIrv(OPTS, [["a"], ["a"], ["a"], ["b"]]);
    expect(r.winnerId).toBe("a");
    expect(r.rounds).toHaveLength(1);
    expect(r.rounds[0].eliminatedId).toBeNull();
  });

  it("eliminates the last-place option and redistributes its ballots", () => {
    // Round 1: a=2, b=2, c=1 -> eliminate c. c's ballot's next pick is b.
    // Round 2: a=2, b=3 -> b wins with a majority of 5.
    const ballots = [["a"], ["a"], ["b"], ["b"], ["c", "b"]];
    const r = computeIrv(OPTS, ballots);
    expect(r.rounds[0].counts).toEqual({ a: 2, b: 2, c: 1 });
    expect(r.rounds[0].eliminatedId).toBe("c");
    expect(r.winnerId).toBe("b");
  });

  it("breaks an elimination tie by removing the later-listed option first", () => {
    // a=2, b=1, c=1: b and c are tied for last; the later-listed (c) is eliminated first.
    const r = computeIrv(OPTS, [["a"], ["a"], ["b"], ["c"]]);
    expect(r.rounds[0].eliminatedId).toBe("c");
  });

  it("calls it a tie when everything left stands level, rather than crowning the first listed", () => {
    expect(computeIrv(OPTS, [["a"], ["b"], ["c"]])).toMatchObject({ isTie: true, winnerId: "a" });
    const two = computeIrv(OPTS, [["a"], ["a"], ["b"], ["c", "b"]]);
    expect(two.rounds).toHaveLength(2);
    expect(two.isTie).toBe(true);
  });

  it("counts exhausted ballots when a ballot has no surviving preference", () => {
    // Round 1: a=2, b=1, c=1 -> eliminate c. c had no next pick -> exhausts.
    const r = computeIrv(OPTS, [["a"], ["a"], ["b"], ["c"]]);
    const last = r.rounds[r.rounds.length - 1];
    expect(last.exhausted).toBeGreaterThanOrEqual(1);
  });

  it("returns no winner for an empty ballot set", () => {
    expect(computeIrv(OPTS, []).winnerId).toBeNull();
  });
});

describe("a poll counted by its own kind", () => {
  const options = OPTS.map((id) => ({ id }));
  it("counts one choice by plurality and a ranked poll by rounds", () => {
    const ballots = [["a", "b"], ["b", "a"], ["b"]];
    expect(resultOf({ pollType: "single", maxChoices: null, options }, ballots).winnerId).toBe("b");
    expect(resultOf({ pollType: "irv", maxChoices: null, options }, ballots).winnerId).toBe("b");
  });

  it("gives every choice of a pick-several ballot a vote, once", () => {
    const several = { pollType: "single", maxChoices: 2, options };
    const ballots = [
      ["a", "c"],
      ["c", "b"],
      ["c", "c"],
    ];
    expect(talliesOf(several, ballots)).toEqual({ a: 1, b: 1, c: 3 });
    expect(resultOf(several, ballots)).toMatchObject({ winnerId: "c", isTie: false });
    // With one choice a ballot, only the first counts.
    expect(talliesOf({ ...several, maxChoices: null }, ballots)).toEqual({ a: 1, b: 0, c: 2 });
  });
});
