import { z } from "zod";
import type { LogProgressInput } from "@foxing/types";
import {
  bookFormat,
  connectionApp,
  goalPeriod,
  goalType,
  librarySort,
  userBookStatus,
} from "../enums";
import { wire } from "./wire";

export const setStatusInput = z.object({
  status: userBookStatus,
});

/** A work on Open Library, by its key there, and the shelf it goes on. */
export const shelveElsewhereInput = z.object({
  key: z.string().regex(/^OL\d{1,12}W$/),
  status: userBookStatus,
  /** The ISBN the book was searched for by. */
  isbn13: z
    .string()
    .regex(/^97[89]\d{10}$/)
    .optional(),
});

/** No book or recording is longer: the longest novels run to a few thousand pages, and a week is 10,080 minutes. */
const place = z.number().int().min(0).max(20_000);
const length = place.min(1);

export const logProgressInput = wire<LogProgressInput>()(
  z
    .object({
      page: place.optional(),
      percent: z.number().min(0).max(100).optional(),
      minutes: place.optional(),
      chapterId: z.string().min(1).max(64).optional(),
      back: z.boolean().optional(),
      pageCountOverride: length.nullable().optional(),
      format: bookFormat.nullable().optional(),
      audioMinutes: length.nullable().optional(),
    })
    // A place is said one way.
    .refine(
      (v) => [v.page, v.percent, v.minutes, v.chapterId].filter((n) => n !== undefined).length <= 1,
    ),
);

export const libraryQuery = z.object({
  status: userBookStatus,
  sort: librarySort.default("updated"),
  cursor: z.string().optional(),
});
export type LibraryQuery = z.input<typeof libraryQuery>;

export const createShelfInput = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(2000).optional(),
  isPublic: z.boolean().optional(),
});
export type CreateShelfInput = z.infer<typeof createShelfInput>;

export const shelfBookInput = z.object({
  bookId: z.string().min(1),
});

export const createGoalInput = z
  .object({
    type: goalType,
    target: z.number().int().positive(),
    periodType: goalPeriod,
    year: z.number().int().min(2000).max(2100),
    month: z.number().int().min(1).max(12).optional(),
    week: z.number().int().min(1).max(53).optional(),
  })
  .refine((v) => v.periodType !== "month" || v.month !== undefined, {
    message: "month is required for a monthly goal",
    path: ["month"],
  })
  .refine((v) => v.periodType !== "week" || v.week !== undefined, {
    message: "week is required for a weekly goal",
    path: ["week"],
  });
export type CreateGoalInput = z.infer<typeof createGoalInput>;

// Editing a goal changes only its target: its type and period are what it is, so to move one you delete and recreate.
export const updateGoalInput = z.object({
  target: z.number().int().positive(),
});
export type UpdateGoalInput = z.infer<typeof updateGoalInput>;

export const updateVocabularyInput = z.object({
  mastered: z.boolean(),
});

/** A Goodreads or StoryGraph file goes up a few books at a time, so one request stays small. */
export const importShelfInput = z.object({
  rows: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(300),
        author: z.string().trim().max(200),
        isbn: z
          .string()
          .regex(/^(\d{9}[\dX]|\d{13})$/)
          .optional(),
        pageCount: length.optional(),
        format: bookFormat.optional(),
        status: userBookStatus,
        finishedAt: z.number().int().positive().optional(),
        ratingHalf: z.number().int().min(1).max(10).optional(),
        review: z.string().max(20000).optional(),
      }),
    )
    .min(1)
    .max(25),
  /** A book club the reader is in: the books they want to read go on its want list too. */
  clubId: z.string().min(1).optional(),
});

export const startConnectionInput = z.object({ app: connectionApp });
