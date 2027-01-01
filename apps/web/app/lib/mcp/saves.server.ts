// The connector's three tools that save: the place, the shelf, and a note.
import { diaryDomain, diaryRepo, libraryRepo, pagesOf, recordReadingSession } from "@foxing/core";
import { z } from "zod";
import { SITE_ORIGIN } from "../origins";
import {
  about,
  type Book,
  chapterNamed,
  findAskedBook,
  type Place,
  placeIn,
  placeWords,
  type ToolContext,
  ToolProblem,
} from "./reading.server";
import { author, book, MINUTE, shelf, stars, tool } from "./tool.server";

export const logReading = tool({
  name: "log_reading",
  title: "Save my place",
  description:
    "Saves how far the reader has got, in any book and any format, in one call. Use it for: I'm on page 212, I'm 40% in, I finished chapter 9, I'm 3 hours into the audiobook, I just read for 30 minutes, I finished it, 4 stars, and to put any of these right. The book goes on their Reading shelf by itself. Say one place only: a page, a percent, a chapter, or audio minutes. If the reader has not said which book or how far, ask first. A plan (read 30 minutes tonight) is not reading, so do not log it.",
  scope: "write",
  input: z.object({
    book,
    author,
    page: z.number().int().min(0).max(20_000).optional(),
    pages_in_copy: z
      .number()
      .int()
      .min(1)
      .max(20_000)
      .optional()
      .describe("How many pages the reader's copy has, when they say."),
    percent: z.number().min(0).max(100).optional().describe("As a Kindle shows it."),
    chapter: z
      .string()
      .max(300)
      .optional()
      .describe('A number ("9"), a title, or "#34" for the 34th chapter of the whole book.'),
    chapter_is_done: z
      .boolean()
      .default(false)
      .describe("True when they finished that chapter. False when they are in it or starting it."),
    audio_minutes_in: z
      .number()
      .int()
      .min(0)
      .max(20_000)
      .optional()
      .describe(
        "How far into the audiobook they are. If they only say how long they listened, use minutes_read and ask where they are now.",
      ),
    audio_minutes_total: z.number().int().min(1).max(20_000).optional(),
    minutes_read: z
      .number()
      .int()
      .min(1)
      .max(1440)
      .optional()
      .describe("How long they just read for. It counts toward the streak and moves no place."),
    finished: z.boolean().default(false).describe("True when they finished the whole book."),
    stars: z.number().min(0.5).max(5).multipleOf(0.5).optional(),
  }),
  run: async (ctx, input) => {
    const { db, userId } = ctx;
    const said = [input.page, input.percent, input.chapter, input.audio_minutes_in].filter(
      (one) => one !== undefined,
    ).length;
    if (said > 1)
      throw new ToolProblem("Say one place only: a page, a percent, a chapter, or audio minutes.");
    if (!said && !input.finished && input.stars === undefined && !input.minutes_read)
      throw new ToolProblem("Nothing to save yet. Ask the reader how far they got.");
    const moves = said > 0 || input.finished || !!input.minutes_read;

    const shelves = await libraryRepo.libraryStatuses(db, userId);
    const found = await findAskedBook(
      ctx,
      input.book,
      input.author,
      moves ? "reading" : "finished",
    );
    const before = await placeIn(ctx, found);
    const path = `/library/${encodeURIComponent(found.id)}`;
    const changed: string[] = [];
    // Finishing keeps the place given with it, so the shelf changes first only for a book being read.
    // Time spent back in a finished book leaves it finished.
    const stays = before.done && (input.finished || said === 0);
    if (moves && before.my.status !== "reading" && !stays)
      await ctx.api("PUT", path, { status: "reading" });

    let ended = input.finished;
    if (said > 0 && !input.finished) {
      const { page } = input;
      let pages = input.pages_in_copy;
      if (page !== undefined && !pages && !before.my.pageCountOverride && !found.pageCount) {
        const usual = await pagesOf(found);
        if (usual && page <= usual) {
          pages = usual;
          changed.push(
            `Foxing went by ${usual} pages, the usual length. If the reader's copy has another number, log it again with pages_in_copy.`,
          );
        }
      }
      const body = placeSaid(before, { ...input, pages_in_copy: pages });
      if (body) await ctx.api("PUT", `${path}/progress`, { ...body, back: true });
      else ended = true;
    }
    if (input.minutes_read) {
      const now = Date.now();
      await recordReadingSession(db, {
        userId,
        bookId: found.id,
        startedAt: new Date(now - input.minutes_read * MINUTE),
        endedAt: new Date(now),
        pagesRead: 0,
      });
      changed.push(`${input.minutes_read} minutes of reading saved for today.`);
    }
    if (ended && !before.done) await ctx.api("PUT", path, { status: "finished" });

    const after = await placeIn(ctx, found);
    if (moves && placeWords(before) !== placeWords(after)) {
      const back = !after.done && (before.done || behind(before, after));
      changed.unshift(
        `${after.done ? "Marked finished" : back ? "Moved BACK" : "Place saved"}. It was: ${shelves[found.id] ? placeWords(before) : "Not on a shelf."} It is now: ${placeWords(after)}`,
      );
    }
    if (input.stars !== undefined) changed.push(await saveStars(ctx, found, input.stars));
    return {
      said: changed.length > 0 ? changed.join(" ") : "Foxing already had that. Nothing changed.",
      ...about(after),
      undo: "To put it back, call log_reading with the old place or stars, or shelve_book with the old shelf.",
    };
  },
});

const behind = (before: Place, after: Place) =>
  before.chapters.length > 0
    ? after.next < before.next
    : after.my.progressPct < before.my.progressPct;

type Said = {
  page?: number;
  pages_in_copy?: number;
  percent?: number;
  chapter?: string;
  chapter_is_done: boolean;
  audio_minutes_in?: number;
  audio_minutes_total?: number;
};

/** The place as the API takes it; null for the end of the book. */
function placeSaid(place: Place, input: Said): Record<string, unknown> | null {
  const { chapters, book: found, my, kind } = place;
  const pages = input.pages_in_copy ?? my.pageCountOverride ?? found.pageCount;
  if (kind === "listing") {
    if (input.chapter !== undefined)
      throw new ToolProblem(
        "Foxing does not have this book's chapters. Ask the reader for a page or a percent.",
      );
    if (input.audio_minutes_in !== undefined) {
      const total = input.audio_minutes_total ?? my.audioMinutes;
      if (!total)
        throw new ToolProblem("Ask the reader how long the audiobook is, then send both.");
      return { minutes: input.audio_minutes_in, audioMinutes: total, format: "audiobook" };
    }
    if (input.page !== undefined && !pages)
      throw new ToolProblem("Ask the reader how many pages their copy has, then send both.");
    return {
      page: input.page,
      percent: input.percent,
      ...(input.pages_in_copy && { pageCountOverride: input.pages_in_copy }),
    };
  }
  // A book with its text here is kept by the chapter, so a page or a percent of another copy becomes the chapter it falls in.
  if (chapters.length === 0)
    throw new ToolProblem(
      "Foxing keeps the place in this book as the reader reads it on foxing.app.",
    );
  let at: number;
  if (input.chapter !== undefined) {
    at = chapterNamed(place, input.chapter) + (input.chapter_is_done ? 1 : 0);
  } else {
    const share =
      input.percent !== undefined
        ? input.percent / 100
        : input.page !== undefined
          ? input.page / (pages || NaN)
          : input.audio_minutes_in! / (input.audio_minutes_total || my.audioMinutes || NaN);
    if (Number.isNaN(share))
      throw new ToolProblem(
        input.page !== undefined
          ? "Ask the reader how many pages their copy has, then send both."
          : "Ask the reader how long the audiobook is, then send both.",
      );
    if (share > 1)
      throw new ToolProblem("That is past the end of the book. Check it with the reader.");
    if (share === 1) return null;
    const minutes = chapters.map((c) => c.minutes ?? 0);
    let left = share * minutes.reduce((sum, m) => sum + m, 0);
    at = minutes.findIndex((m) => (left -= m) < 0);
    if (at < 0) at = chapters.length - 1;
  }
  return chapters[at] ? { chapterId: chapters[at].id } : null;
}

/** The latest stars are put right while they are private and a day old at most; older or shared ones are kept, and new ones written beside them. */
async function saveStars(ctx: ToolContext, { id }: Book, given: number): Promise<string> {
  const { db, userId, timezone } = ctx;
  const last = await diaryRepo.latestEntryForBook(db, userId, id);
  const ratingHalf = Math.round(given * 2);
  const was = last?.ratingHalf ? ` They were ${stars(last.ratingHalf)}.` : "";
  if (last?.ratingHalf === ratingHalf) return `It already had ${given} stars.`;
  const recent =
    last?.visibility === "private" && Date.now() - last.updatedAt.getTime() < 24 * 60 * MINUTE;
  if (recent) await diaryDomain.updateEntry(db, { userId, timezone }, last.id, { ratingHalf });
  else await ctx.api("POST", "/diary", { bookId: id, ratingHalf });
  return `${given} stars saved. Only the reader sees them.${was}`;
}

export const shelveBook = tool({
  name: "shelve_book",
  title: "Put a book on a shelf",
  description:
    "Puts a book on one of the reader's shelves or moves it to another: want to read, reading, finished, paused, or did not finish. It works for any book, in Foxing's library or not. To save a page or stars use log_reading.",
  scope: "write",
  input: z.object({ book, author, shelf }),
  run: async (ctx, input) => {
    const statuses = await libraryRepo.libraryStatuses(ctx.db, ctx.userId);
    const found = await findAskedBook(ctx, input.book, input.author, input.shelf);
    const was = statuses[found.id] ?? null;
    if (was !== input.shelf)
      await ctx.api("PUT", `/library/${encodeURIComponent(found.id)}`, { status: input.shelf });
    return {
      said:
        was === input.shelf
          ? `It was already on that shelf (${was}).`
          : `Shelved ${found.title}. It was: ${was ?? "not on a shelf"}. It is now: ${input.shelf}.`,
      ...about(await placeIn(ctx, found)),
      ...(was && was !== input.shelf && { undo: `Call shelve_book with ${was}.` }),
    };
  },
});

export const saveNote = tool({
  name: "save_note",
  title: "Save a note",
  description:
    "Saves the reader's own words, or a line they liked from a book, as a private note on Foxing. Save only what the reader wrote or read out. Never save words of yours: if they ask for that, offer to save what they write instead.",
  scope: "write",
  input: z.object({
    words: z
      .string()
      .max(20_000)
      .optional()
      .describe("What the reader thinks, in their own words."),
    passage: z.string().max(20_000).optional().describe("The line from the book, word for word."),
    book: book
      .optional()
      .describe(
        "The book it is about. Use the one you are talking about, and ask if that is not clear.",
      ),
    chapter: z
      .string()
      .max(300)
      .optional()
      .describe("The chapter it is about, when that is not the one they are in."),
    author,
  }),
  run: async (ctx, input) => {
    const [words, passage] = [input.words?.trim(), input.passage?.trim()];
    if (!words && !passage) throw new ToolProblem("Ask the reader what to save.");
    if (!input.book && !passage) throw new ToolProblem("Ask the reader which book this is about.");
    const shelves = await libraryRepo.libraryStatuses(ctx.db, ctx.userId);
    const found = input.book ? await findAskedBook(ctx, input.book, input.author, "reading") : null;
    const place = found && (await placeIn(ctx, found));
    const at =
      place && input.chapter && place.chapters.length > 0
        ? place.chapters[chapterNamed(place, input.chapter)]
        : place && !place.done && place.my.status
          ? place.chapters[place.next]
          : undefined;
    await ctx.api("POST", "/annotations", {
      id: crypto.randomUUID(),
      type: passage ? "commonplace" : "note",
      bookId: found?.id ?? null,
      quote: passage,
      body: words,
      ...(at && !passage && { chapterId: at.id }),
    });
    return {
      said: `Saved. Only the reader sees it.${
        found && !shelves[found.id] && place?.my.status
          ? ` ${found.title} was not on a shelf, so it is on Reading now.`
          : ""
      }`,
      saved: { passage, words, book: found?.title ?? null },
      link: `${SITE_ORIGIN}/commonplace`,
      undo: "The reader can remove it at the link.",
    };
  },
});
