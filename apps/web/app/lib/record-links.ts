// The reading record's pages, listed once for the account menu, Me and the search palette. No React and nothing through the
// app's ~ alias: the palette's island is bundled on its own.
import { linkOpen } from "@foxing/client/not-open";

export const READING_LINKS = [
  { to: "/stats", label: "Stats" },
  { to: "/goals", label: "Goals" },
  { to: "/year", label: "Year in reading" },
] as const;
/** Saved words, while the page is open: a list of one or none. */
export const VOCABULARY_LINKS = [{ to: "/vocabulary", label: "Vocabulary" }].filter((l) =>
  linkOpen(l.to),
);
export const COLLECTION_LINKS = [
  { to: "/diary", label: "Diary" },
  { to: "/lists", label: "Lists" },
  { to: "/highlights", label: "Highlights" },
  { to: "/commonplace", label: "Commonplace" },
];
