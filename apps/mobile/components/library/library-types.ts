import { SHELF_LABELS } from "@foxing/types";
import type * as W from "@foxing/types";

const SHELF_ORDER: W.ShelfStatus[] = ["reading", "paused", "want", "finished", "abandoned"];

export const STATUS_SHELVES = SHELF_ORDER.map((status) => ({
  status,
  label: SHELF_LABELS[status],
}));

export type SortKey = Exclude<W.LibrarySort, "finished">;

export const SORT_OPTIONS: Array<{ id: SortKey; label: string }> = [
  { id: "updated", label: "Recently updated" },
  { id: "title", label: "Title" },
  { id: "author", label: "Author" },
];

/** A book on a shelf: from the library, or on a shelf the reader made with no status of its own. */
export type BookRow = Pick<
  W.LibraryEntry,
  | "bookId"
  | "slug"
  | "title"
  | "author"
  | "coverUrl"
  | "progressPct"
  | "updatedAt"
  | "readable"
  | "fileStatus"
  | "fileProblem"
> & { status: W.ShelfStatus | null };
