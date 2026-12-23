import type * as W from "@foxing/types";

export type ShelfKey =
  | { kind: "status"; status: W.ShelfStatus; label: string }
  | { kind: "custom"; shelfId: string; label: string };

export const STATUS_SHELVES: Array<{ status: W.ShelfStatus; label: string }> = [
  { status: "reading", label: "Reading" },
  { status: "paused", label: "Paused" },
  { status: "want", label: "Want to Read" },
  { status: "finished", label: "Finished" },
  { status: "abandoned", label: "Abandoned" },
];

export const shelfLabel = (status: W.ShelfStatus) =>
  STATUS_SHELVES.find((s) => s.status === status)!.label;

export type SortKey = "updated" | "title" | "author";

export const SORT_OPTIONS: Array<{ id: SortKey; label: string }> = [
  { id: "updated", label: "Recently updated" },
  { id: "title", label: "Title" },
  { id: "author", label: "Author" },
];

/** A book on a shelf: from the library, or on a shelf the reader made with no status of its own. */
export type BookRow = Pick<
  W.LibraryEntry,
  "bookId" | "slug" | "title" | "author" | "coverUrl" | "progressPct" | "updatedAt" | "readable"
> & { status: W.ShelfStatus | null };
