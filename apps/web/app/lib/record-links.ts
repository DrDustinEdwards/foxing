// The reading record's pages, listed once for the account menu, Me and the search palette. No React and no imports: the
// palette's island is bundled on its own.
export const READING_LINKS = [
  { to: "/stats", label: "Stats" },
  { to: "/goals", label: "Goals" },
  { to: "/year", label: "Year in reading" },
] as const;
export const VOCABULARY_LINK = { to: "/vocabulary", label: "Vocabulary" };
export const COLLECTION_LINKS = [
  { to: "/diary", label: "Diary" },
  { to: "/lists", label: "Lists" },
  { to: "/highlights", label: "Highlights" },
  { to: "/commonplace", label: "Commonplace" },
];
