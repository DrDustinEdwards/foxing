import { act } from "react";
import { beforeEach, expect, test, vi } from "vitest";

const sent: unknown[] = [];
let answer: unknown;
const write = vi.hoisted(() => (kind: string) => () => ({
  pending: false,
  error: null,
  run: async (input: object) => (sent.push({ kind, ...input }), answer),
}));
vi.mock("../src/social", () => ({ DIARY_TOUCHES: [], useCreateDiaryEntry: write("create") }));
// The update is the form's own write; its input carries the entry's id.
vi.mock("../src/query", () => ({ useWrite: write("update") }));
vi.mock("../src/provider", () => ({ useApi: () => ({}) }));

import { halvesFrom, useDiaryForm } from "../src/diary-form";
import { renderHook } from "./render-hook";

beforeEach(() => {
  sent.length = 0;
  answer = { entry: { id: "d1" } };
});

test("a new entry is saved for its book, with an empty review left out", async () => {
  const form = renderHook(() => useDiaryForm());
  expect(form.now.changed).toBe(false);
  act(() => form.now.set({ ratingHalf: halvesFrom(3.5), review: "  " }));
  expect(form.now.changed).toBe(true);
  expect(await form.now.save("b1")).toBe(true);
  expect(sent).toEqual([
    {
      kind: "create",
      bookId: "b1",
      ratingHalf: 7,
      review: null,
      containsSpoilers: false,
      visibility: "public",
    },
  ]);
});

test("an entry is edited from what it says, its rating can be cleared, and a refusal is not a save", async () => {
  const entry = {
    id: "d1",
    ratingHalf: 8,
    review: "Good",
    containsSpoilers: true,
    visibility: "private" as const,
  };
  const form = renderHook(() => useDiaryForm(entry));
  act(() => form.now.set({ ratingHalf: halvesFrom(0) }));
  answer = undefined;
  expect(await form.now.save("b1")).toBe(false);
  expect(sent).toEqual([{ kind: "update", id: "d1", ratingHalf: null }]);
});
