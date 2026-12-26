import { describe, expect, it } from "vitest";
import {
  type Copy,
  fieldsFor,
  placeWords,
  progressInput,
  progressWords,
} from "../src/progress-form";

const copy = (over: Partial<Copy> = {}): Copy => ({
  progressPct: 0,
  pageCountOverride: null,
  format: null,
  audioMinutes: null,
  ...over,
});

describe("the form for a place said by hand", () => {
  it("shows a page of the book's count, or of the reader's own", () => {
    const at = copy({ progressPct: (142 / 384) * 100 });
    expect(fieldsFor(at, 384)).toEqual({ format: null, at: "142", total: "384" });
    expect(placeWords(at, 384)).toBe("Page 142 of 384");
    expect(fieldsFor(copy({ progressPct: 25, pageCountOverride: 400 }), 384)).toMatchObject({
      at: "100",
      total: "400",
    });
    expect(placeWords(copy(), 384)).toBeNull();
  });

  it("shows a percent while no page count is known, and an audiobook in hours and minutes", () => {
    const bare = copy({ progressPct: 37.4 });
    expect(fieldsFor(bare, null)).toMatchObject({ at: "37", total: "" });
    expect(placeWords(bare, null)).toBe("37% read");
    expect(progressWords(fieldsFor(bare, null)).at).toBe("Percent read");
    expect(progressWords(fieldsFor(bare, 384)).at).toBe("Page you are on");

    const audio = copy({ format: "audiobook", audioMinutes: 585, progressPct: 50 });
    expect(fieldsFor(audio, 384)).toMatchObject({ at: "4:53", total: "9:45" });
    expect(placeWords(audio, 384)).toBe("4:53 of 9:45 listened");
    // Its length is asked before any time can be shown.
    const unknown = copy({ format: "audiobook", progressPct: 50 });
    expect(fieldsFor(unknown, 384)).toMatchObject({ at: "", total: "" });
    expect(placeWords(unknown, 384)).toBe("50% read");
  });

  it("sends the place, and of the copy only what changed", () => {
    const mine = copy();
    expect(progressInput({ format: null, at: "142", total: "384" }, mine, 384)).toEqual({
      page: 142,
    });
    expect(progressInput({ format: "print", at: " 142 ", total: "400" }, mine, 384)).toEqual({
      format: "print",
      page: 142,
      pageCountOverride: 400,
    });
    // Back to the book's own count, the reader's is taken away.
    expect(
      progressInput({ format: null, at: "1", total: "384" }, copy({ pageCountOverride: 400 }), 384),
    ).toEqual({ page: 1, pageCountOverride: null });
    expect(progressInput({ format: null, at: "40", total: "" }, mine, null)).toEqual({
      percent: 40,
    });
    expect(progressInput({ format: "audiobook", at: "2:30", total: "10:00" }, mine, 384)).toEqual({
      format: "audiobook",
      minutes: 150,
      audioMinutes: 600,
    });
    const audio = copy({ format: "audiobook", audioMinutes: 600 });
    expect(progressInput({ format: "audiobook", at: "0:05", total: "10:00" }, audio, null)).toEqual(
      { minutes: 5 },
    );
  });

  it("sends nothing while a box cannot be read", () => {
    const mine = copy();
    for (const [at, total] of [
      ["", "384"],
      ["1.5", "384"],
      ["-1", "384"],
      ["12", "0"],
      ["12", "many"],
    ])
      expect(progressInput({ format: "ebook", at, total }, mine, 384)).toBeNull();
    for (const [at, total] of [
      ["150", "10:00"],
      ["2:30", ""],
      ["2:75", "10:00"],
      ["2:30", "0:00"],
    ])
      expect(progressInput({ format: "audiobook", at, total }, mine, 384)).toBeNull();
  });
});
