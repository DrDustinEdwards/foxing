// How far through the book a saved position is.
import { describe, expect, it } from "vitest";
import { annotationPct } from "../src/domain/chapter-position";

const loc = (totalProgression: number | undefined) => ({
  href: "chap.html",
  type: "text/html",
  locations: totalProgression === undefined ? {} : { totalProgression },
});

describe("annotationPct", () => {
  it("reads totalProgression as a whole-book percentage", () => {
    expect(annotationPct(loc(0))).toBe(0);
    expect(annotationPct(loc(0.5))).toBe(50);
    expect(annotationPct(loc(1))).toBe(100);
    expect(annotationPct(loc(0.4567))).toBe(45.7);
  });

  it("clamps out-of-range progression", () => {
    expect(annotationPct(loc(-1))).toBe(0);
    expect(annotationPct(loc(2))).toBe(100);
  });

  it("returns null when there is no progression (gate cannot fire on position)", () => {
    expect(annotationPct(loc(undefined))).toBeNull();
    expect(annotationPct(null)).toBeNull();
    expect(annotationPct(undefined)).toBeNull();
    expect(annotationPct({ href: "x", type: "t" })).toBeNull();
  });
});
