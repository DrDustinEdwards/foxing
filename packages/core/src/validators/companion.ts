// `action` accepts the on-demand actions ONLY: the 4 free-cached generators are Queue-only. No chapter or place is accepted:
// the server works those out from the reader's own records.
import { z } from "zod";
import { PLUS_ACTION_NAMES } from "../companion/registry";

export const companionSelection = z.object({
  text: z.string().min(1).max(4000),
  locator: z.unknown().optional(),
});

/** The languages Translate offers. The name goes into the system prompt, so it is one of these, never free text a reader could write instructions in. */
export const TRANSLATE_LANGUAGES = [
  "English",
  "Spanish",
  "French",
  "German",
  "Italian",
  "Japanese",
  "Mandarin",
] as const;

export const companionInput = z.object({
  action: z.enum(PLUS_ACTION_NAMES as [string, ...string[]]),
  bookId: z.string().min(1),
  readId: z.string().min(1).optional(),
  forChapterId: z.string().min(1).optional(),
  fromChapterId: z.string().min(1).optional(),
  threadId: z.string().min(1).optional(),
  message: z.string().max(4000).optional(),
  selection: companionSelection.optional(),
  targetLanguage: z.enum(TRANSLATE_LANGUAGES).optional(),
});
export type CompanionInput = z.infer<typeof companionInput>;
