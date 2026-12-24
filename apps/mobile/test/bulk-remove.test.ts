import { expect, test } from "vitest";
import { bulkRemovable } from "../lib/bulk-remove";

const books = [
  { bookId: "catalog", fileStatus: null },
  { bookId: "shelf-only" },
  { bookId: "upload-ready", fileStatus: "ready" },
  { bookId: "upload-failed", fileStatus: "failed" },
  { bookId: "not-selected", fileStatus: null },
];

test("bulk Remove skips every book the reader uploaded, whatever state its file is in", () => {
  const selected = new Set(["catalog", "shelf-only", "upload-ready", "upload-failed"]);
  expect(bulkRemovable(books, selected).map((b) => b.bookId)).toEqual(["catalog", "shelf-only"]);
});

test("a selection of uploads only leaves nothing to remove", () => {
  expect(bulkRemovable(books, new Set(["upload-ready", "upload-failed"]))).toEqual([]);
});
