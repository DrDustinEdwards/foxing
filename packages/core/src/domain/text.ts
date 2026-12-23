import { nanoid } from "nanoid";

/** An address nobody can guess for a book that is not Foxing's: an upload, a release, a listing or an imported shelf's book. */
export const bookSlug = (kind: "u" | "r" | "l" | "i") =>
  `${kind}_${nanoid(14)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "x")}`;

// normalizeText is the popular-highlights aggregation key: aggregate on normalized selected text, not locator/CFI; the same input from any
// client must give the same key.
export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "") // strip combining diacritics left by NFKD
    .replace(/[^\p{L}\p{N}\s]/gu, "") // drop punctuation/symbols
    .replace(/\s+/g, " ")
    .trim();
}
