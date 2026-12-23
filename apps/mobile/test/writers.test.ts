import { boughtBooks, chapterDay, freeWords, pageCounts } from "@foxing/client/writers";
import type { Order, WriterBook, WriterChapter, WriterPage } from "@foxing/types";
import { describe, expect, it } from "vitest";

const viewed = (viewer: object) =>
  ({ viewer: { isOwner: false, seat: null, ...viewer } }) as WriterPage;
const chapter = (over: Partial<WriterChapter> = {}) =>
  ({
    chapterId: "c",
    title: "One",
    opensAt: 10,
    freeAt: 20,
    isOpen: false,
    ...over,
  }) as WriterChapter;
const free = (freeChapters: number, freeAfterDays: number | null) =>
  ({ freeChapters, freeAfterDays }) as WriterBook;

describe("the day beside a chapter", () => {
  it("is the day it is free to a visitor, and members only without one", () => {
    expect(chapterDay(chapter(), viewed({}))).toEqual({ own: false, at: 20 });
    expect(chapterDay(chapter({ freeAt: null }), viewed({}))).toEqual({ own: false, at: null });
  });

  it("is the day it opens to a member, one whose payment is being retried too", () => {
    for (const status of ["active", "past_due"])
      expect(chapterDay(chapter(), viewed({ seat: { status } }))).toEqual({ own: true, at: 10 });
    expect(chapterDay(chapter(), viewed({ seat: { status: "left" } }))?.own).toBe(false);
  });

  it("is said of an open chapter to its writer alone", () => {
    expect(chapterDay(chapter({ isOpen: true }), viewed({}))).toBeNull();
    expect(chapterDay(chapter({ isOpen: true }), viewed({ isOwner: true }))?.at).toBe(10);
  });
});

describe("a writer's words", () => {
  it("says what is free", () => {
    expect(freeWords(free(3, 0), true)).toBe("Every chapter is free as it opens.");
    expect(freeWords(free(1, null), true)).toBe(
      "The first chapter is free. The rest are for members.",
    );
    expect(freeWords(free(2, null), false)).toBe("The first 2 chapters are free.");
    expect(freeWords(free(2, 1), false)).toBe(
      "The first 2 chapters are free. Later ones are free 1 day after they open.",
    );
  });

  it("counts members and followers", () => {
    expect(pageCounts({ members: 1, followers: 0 } as Parameters<typeof pageCounts>[0])).toBe(
      "1 member · 0 followers",
    );
  });
});

it("keeps a bought book until its money is back", () => {
  const order = (status: string, book: object | null = { id: "b" }) => ({ status, book }) as Order;
  const held = boughtBooks([
    order("paid"),
    order("disputed"),
    order("refunded"),
    order("pending"),
    order("paid", null),
  ]);
  expect(held.map((b) => b.order.status)).toEqual(["paid", "disputed"]);
});
