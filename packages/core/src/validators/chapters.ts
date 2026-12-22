import { z } from "zod";
import { CHAPTER_LIMIT, FILE_CHAPTER_LIMIT } from "../domain/chapters";

const title = z.string().trim().min(1).max(300);

export const setBookChaptersInput = z.object({
  chapters: z
    .array(z.object({ id: z.string().min(1).optional(), title, isBody: z.boolean().optional() }))
    .max(FILE_CHAPTER_LIMIT),
});

export const mergeChapterInput = z.object({ intoChapterId: z.string().min(1) });

export const finishChapterInput = z.object({ includeEarlier: z.boolean().optional() });

export const createListingInput = z.object({
  title,
  author: z.string().trim().min(1).max(200),
  isbn13: z
    .string()
    .trim()
    .regex(/^97[89]\d{10}$/)
    .optional(),
  coverUrl: z
    .url({ protocol: /^https$/ })
    .max(500)
    .optional(),
  chapters: z.array(z.object({ title })).min(1).max(CHAPTER_LIMIT),
});

/** `reader_chapter` in POST /sync. */
export const readerChapterPayload = z.object({
  bookId: z.string().min(1),
  chapterId: z.string().min(1),
  reachedAt: z.number().int().min(0).optional(),
  finishedAt: z.number().int().min(0).optional(),
});
