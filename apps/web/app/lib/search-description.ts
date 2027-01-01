// Apart from seo.ts so only the pages with long descriptions load it: route weight is budgeted.
import { SERP_DESCRIPTION, serpWidth } from "@drdustinedwards/site-helpers/head";

// A period after an initial or a title ("P. G.", "Dr.") does not end a sentence.
const SENTENCE_END =
  /(?<!\b(?:[A-Z]|Dr|Mr|Mrs|Ms|St|Jr|Sr|Col|Gen|Capt|Rev|Prof|Sgt|Lt|Mt|Sir|vs))[.!?]["”’)]?(?=\s+["“‘(]?[\p{Lu}\p{N}]|\s*$)/gu;

const fitsSerp = (text: string) => serpWidth(text, SERP_DESCRIPTION.font) <= SERP_DESCRIPTION.px;

/** The first of `texts` that a search result can show uncut, whole or as its leading whole sentences; else the last one. */
export function searchDescription(...texts: string[]): string {
  for (const text of texts) {
    if (fitsSerp(text)) return text;
    const ends = [...text.matchAll(SENTENCE_END)].map((m) => m.index + m[0].length);
    const end = ends.filter((at) => fitsSerp(text.slice(0, at))).pop();
    if (end) return text.slice(0, end);
  }
  return texts.at(-1) ?? "";
}
