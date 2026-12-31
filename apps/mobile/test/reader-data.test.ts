import type * as W from "@foxing/types";
import { type InfiniteData, QueryClient } from "@tanstack/react-query";
import { beforeEach, expect, test, vi } from "vitest";

const queryClient = new QueryClient();
const queued: unknown[] = [];
let keeps = true;

vi.mock("@foxing/client", () => ({
  keys: {
    allMyAnnotations: ["annotations", "mine"],
    myAnnotations: (types: string) => ["annotations", "mine", types],
    annotations: (bookId: string) => ["annotations", bookId],
    vocabulary: ["vocabulary"],
  },
}));
vi.mock("@/components/reader/readium-helpers", () => ({}));
vi.mock("react", () => ({ useEffect: () => {}, useMemo: <T>(make: () => T) => make() }));
vi.mock("@tanstack/react-query", async (real) => ({
  ...(await real()),
  useQueryClient: () => queryClient,
}));
vi.mock("../lib/sync-queue", () => ({ clientId: () => "new" }));
vi.mock("../lib/api", () => ({
  queryClient,
  queueWrite: async (op: unknown) => {
    if (keeps) queued.push(op);
    return keeps;
  },
}));

const { changeNote, removeWord, setMastered, useReaderWrites } = await import("../lib/reader-data");

const note = (id: string) =>
  ({ id, bookId: "b1", body: null, visibility: "friends" }) as W.ReadNote;
const MINE = ["annotations", "mine", "highlight"];
const MARGIN = ["annotations", "b1", "none"];
const listed = () =>
  queryClient.getQueryData<InfiniteData<W.MyNotesPage>>(MINE)!.pages.flatMap((p) => p.notes);
const margin = () => queryClient.getQueryData<W.BookNotes>(MARGIN)!.mine;

beforeEach(() => {
  queued.length = 0;
  keeps = true;
  queryClient.setQueryData(MINE, {
    pages: [{ notes: [note("n1"), note("n2")], nextCursor: null }],
    pageParams: [null],
  });
  queryClient.setQueryData(MARGIN, { mine: [note("n1"), note("n2")], leader: [], group: [] });
  queryClient.setQueryData(["vocabulary"], [{ id: "w1", word: "foxed", definition: "spotted" }]);
});

test("a change to a note is queued, and shows in the lists under Me and the book's margin", async () => {
  expect(await changeNote(note("n1"), { body: "mine" })).toBe(true);
  expect(queued).toEqual([
    { id: "n1", resource: "annotation", verb: "update", payload: { body: "mine" } },
  ]);
  expect(listed().map((n) => n.body)).toEqual(["mine", null]);
  expect(margin().map((n) => n.body)).toEqual(["mine", null]);
  // Who sees the other note is as it was.
  expect(listed()[1].visibility).toBe("friends");
});

test("a delete is queued, and the note leaves both", async () => {
  await changeNote(note("n2"), null);
  expect(queued).toEqual([{ id: "n2", resource: "annotation", verb: "delete" }]);
  expect(listed().map((n) => n.id)).toEqual(["n1"]);
  expect(margin().map((n) => n.id)).toEqual(["n1"]);
});

test("a change the phone could not keep shows nowhere", async () => {
  keeps = false;
  expect(await changeNote(note("n1"), { body: "mine" })).toBe(false);
  expect(listed()[0].body).toBeNull();
});

test("a mastered word is queued whole, as the server reads a word", async () => {
  await setMastered({ id: "w1", word: "foxed", definition: "spotted" } as W.VocabularyWord, true);
  expect(queued).toEqual([
    {
      id: "w1",
      resource: "vocabulary",
      verb: "update",
      payload: { word: "foxed", definition: "spotted", mastered: true },
    },
  ]);
  expect(queryClient.getQueryData<W.VocabularyWord[]>(["vocabulary"])![0].mastered).toBe(true);
});

test("a removed word goes through the queue, after any change to it, and leaves the list", async () => {
  await removeWord("w1");
  expect(queued).toEqual([{ id: "w1", resource: "vocabulary", verb: "delete" }]);
  expect(queryClient.getQueryData(["vocabulary"])).toEqual([]);
});

test("a highlight the phone could not keep is taken back off the page", async () => {
  keeps = false;
  useReaderWrites("b1").addAnnotation({ type: "highlight", locator: null, quote: "A line." });
  expect(margin()).toHaveLength(3);
  await Promise.resolve();
  await Promise.resolve();
  expect(margin().map((n) => n.id)).toEqual(["n1", "n2"]);
});
