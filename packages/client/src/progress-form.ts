// The form for a place said by hand, in a book Foxing holds no text for, for the website and the phone: its fields, its words, and
// what it sends. Each app only draws it. Its own entry, outside the barrel.
import {
  BOOK_FORMATS,
  type BookFormat,
  FORMAT_LABELS,
  type LogProgressInput,
  type MyBookState,
} from "@foxing/types";
import { useState } from "react";
import { useLogProgress } from "./library";

/** What the form reads of the reader's shelf. */
export type Copy = Pick<
  MyBookState,
  "progressPct" | "pageCountOverride" | "format" | "audioMinutes"
>;

/** The boxes as typed. `at` is a page, a percent while no page count is known, or the time listened; `total` is the copy's length. */
export interface ProgressFields {
  format: BookFormat | null;
  at: string;
  total: string;
}

export const FORMATS = BOOK_FORMATS.map((value) => ({ value, label: FORMAT_LABELS[value] }));

/** Minutes as a player shows them: 150 is 2:30. */
const clock = (minutes: number) =>
  `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;

/** A time typed that way, in minutes; null when it is not one. */
function minutesOf(text: string): number | null {
  const time = /^(\d{1,3}):([0-5]\d)$/.exec(text.trim());
  return time ? Number(time[1]) * 60 + Number(time[2]) : null;
}

/** A whole number typed, from 0; null when it is not one. */
const wholeOf = (text: string) => (/^\d{1,5}$/.test(text.trim()) ? Number(text) : null);

/** The boxes for a copy as the shelf has it: an audiobook in time, any other in pages, or in percent while no page count is known. */
export function fieldsFor(copy: Copy, bookPages: number | null): ProgressFields {
  const audio = copy.format === "audiobook";
  const total = audio ? copy.audioMinutes : (copy.pageCountOverride ?? bookPages);
  const say = audio ? clock : String;
  return {
    format: copy.format,
    // An audiobook with no length yet has no time to show.
    at: audio && !total ? "" : say(Math.round((copy.progressPct / 100) * (total ?? 100))),
    total: total ? say(total) : "",
  };
}

/** The labels over the boxes, and what to say when one cannot be read. */
export function progressWords({ format, total }: ProgressFields) {
  if (format === "audiobook")
    return {
      at: "Time listened",
      total: "Length of the audiobook",
      help: "Hours and minutes, like 9:45.",
      problem: "Write both times as hours and minutes, like 9:45.",
    };
  return total.trim() === ""
    ? {
        at: "Percent read",
        total: "Pages in your copy",
        help: "Add the page count to track by page.",
        problem: "Write the percent as a whole number.",
      }
    : {
        at: "Page you are on",
        total: "Pages in your copy",
        help: undefined,
        problem: "Write the page and the page count as whole numbers.",
      };
}

/** How far the reader is, in the words of their copy; null before they have started. */
export function placeWords(copy: Copy, bookPages: number | null): string | null {
  if (copy.progressPct <= 0) return null;
  const { at, total } = fieldsFor(copy, bookPages);
  if (!total) return `${Math.round(copy.progressPct)}% read`;
  return copy.format === "audiobook" ? `${at} of ${total} listened` : `Page ${at} of ${total}`;
}

/** What the boxes send: the place, and only what changed of the copy. Null when a box cannot be read. */
export function progressInput(
  { format, at, total }: ProgressFields,
  copy: Copy,
  bookPages: number | null,
): LogProgressInput | null {
  const changed: LogProgressInput = format === copy.format ? {} : { format };
  if (format === "audiobook") {
    const [minutes, audioMinutes] = [minutesOf(at), minutesOf(total)];
    if (minutes === null || !audioMinutes) return null;
    return { ...changed, minutes, ...(audioMinutes !== copy.audioMinutes && { audioMinutes }) };
  }
  const [place, pages] = [wholeOf(at), total.trim() === "" ? null : wholeOf(total)];
  if (place === null || pages === 0 || (pages === null && total.trim() !== "")) return null;
  // The book's own page count is not kept again as the reader's.
  const own = pages === bookPages ? null : pages;
  return {
    ...changed,
    ...(pages ? { page: place } : { percent: place }),
    ...(own !== copy.pageCountOverride && { pageCountOverride: own }),
  };
}

/** The form for one book on the reader's shelf. `save` answers whether it was saved. */
export function useProgressForm(bookId: string, copy: Copy, bookPages: number | null) {
  const [fields, setFields] = useState(() => fieldsFor(copy, bookPages));
  const [problem, setProblem] = useState<string | null>(null);
  const log = useLogProgress();
  const words = progressWords(fields);
  return {
    fields,
    words,
    /** Another format is said in its own boxes, so they start again from the shelf. */
    setFormat: (format: BookFormat) => setFields(fieldsFor({ ...copy, format }, bookPages)),
    set: (typed: Partial<Omit<ProgressFields, "format">>) => setFields({ ...fields, ...typed }),
    pending: log.pending,
    error: problem ?? log.error,
    async save() {
      const input = progressInput(fields, copy, bookPages);
      setProblem(input ? null : words.problem);
      return !!input && !!(await log.run({ bookId, ...input }));
    },
  };
}
