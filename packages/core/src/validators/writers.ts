import { z } from "zod";

/** $1 to $50 a month. */
export const writerPageInput = z.object({
  about: z.string().trim().max(4000).nullable(),
  adultsOnly: z.boolean(),
  isOpen: z.boolean(),
  price: z.object({ cents: z.number().int().min(100).max(5000) }).nullable(),
});

/** The finished ebook, $1 to $100. */
export const releasePageInput = z.object({
  priceCents: z.number().int().min(100).max(10_000).nullable(),
  freeChapters: z.number().int().min(1).max(1000),
  freeAfterDays: z.number().int().min(0).max(365).nullable(),
  chapters: z
    .array(z.object({ chapterId: z.string().min(1).max(40), opensAt: z.number().int().nullable() }))
    .max(1000),
});

export const recommendInput = z.object({
  usernames: z.array(z.string().trim().min(1).max(64)).max(10),
});

export const shareEmailInput = z.object({ shareEmail: z.boolean() });
