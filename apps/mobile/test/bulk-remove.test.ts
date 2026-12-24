import { expect, test } from "vitest";
import { bulkRemovable } from "../lib/bulk-remove";

const books = [
  { bookId: "catalog", fileStatus: null },
  { bookId: "upload-ready", fileStatus: "ready" },
  { bookId: "upload-failed", fileStatus: "failed" },
  { bookId: "not-selected", fileStatus: null },
];

test("bulk Remove skips every book the reader uploaded, whatever state its file is in", () => {
  const selected = new Set(["catalog", "upload-ready", "upload-failed"]);
  expect(bulkRemovable(books, selected).map((b) => b.bookId)).toEqual(["catalog"]);
});

test("a selection of uploads only leaves nothing to remove", () => {
  expect(bulkRemovable(books, new Set(["upload-ready", "upload-failed"]))).toEqual([]);
});
