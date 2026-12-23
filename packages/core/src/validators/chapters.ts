import { z } from "zod";
import { CHAPTER_LIMIT, FILE_CHAPTER_LIMIT } from "../domain/chapters";
import { webUrl } from "./web-url";

export const chapterTitle = z.string().trim().min(1).max(300);

export const setBookChaptersInput = z.object({
  chapters: z
    .array(
      z.object({
        id: z.string().min(1).optional(),
        title: chapterTitle,
        isBody: z.boolean().optional(),
      }),
    )
    .max(FILE_CHAPTER_LIMIT),
  remove: z.string().min(1).optional(),
});

export const mergeChapterInput = z.object({ intoChapterId: z.string().min(1) });

export const finishChapterInput = z.object({ includeEarlier: z.boolean().optional() });

export const createListingInput = z.object({
  title: z.string().trim().min(1).max(300),
  author: z.string().trim().min(1).max(200),
  isbn13: z
    .string()
    .trim()
    .regex(/^97[89]\d{10}$/)
    .optional(),
  coverUrl: webUrl(500).optional(),
  chapters: z
    .array(z.object({ title: chapterTitle }))
    .min(1)
    .max(CHAPTER_LIMIT),
});

/** `reader_chapter` in POST /sync. */
export const readerChapterPayload = z.object({
  bookId: z.string().min(1),
  chapterId: z.string().min(1),
  reachedAt: z.number().int().min(0).optional(),
  finishedAt: z.number().int().min(0).optional(),
});
