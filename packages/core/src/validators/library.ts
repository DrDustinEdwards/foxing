import { z } from "zod";
import { goalPeriod, goalType, userBookStatus } from "../enums";

export const setStatusInput = z.object({
  status: userBookStatus,
});
export type SetStatusInput = z.infer<typeof setStatusInput>;

export const createShelfInput = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).optional(),
  isPublic: z.boolean().optional(),
});
export type CreateShelfInput = z.infer<typeof createShelfInput>;

export const shelfBookInput = z.object({
  bookId: z.string().min(1),
});
export type ShelfBookInput = z.infer<typeof shelfBookInput>;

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

// Editing a goal changes only its target (its period is intrinsic; to move the period
// you delete and recreate). Type is optional so a books/pages goal can be retargeted.
export const updateGoalInput = z.object({
  target: z.number().int().positive(),
  type: goalType.optional(),
});
export type UpdateGoalInput = z.infer<typeof updateGoalInput>;

export const updateVocabularyInput = z.object({
  mastered: z.boolean(),
});
export type UpdateVocabularyInput = z.infer<typeof updateVocabularyInput>;

/** A Goodreads or StoryGraph file goes up a few books at a time, so one request stays small. */
export const importShelfInput = z.object({
  rows: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(300),
        author: z.string().trim().max(200),
        isbn13: z
          .string()
          .regex(/^97[89]\d{10}$/)
          .optional(),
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
export type ImportShelfInput = z.infer<typeof importShelfInput>;
