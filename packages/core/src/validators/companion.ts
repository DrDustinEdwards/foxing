// `action` accepts the on-demand actions ONLY: the 4 free-cached generators are Queue-only. The reader's own
// place is never accepted: the server works it out from their records. Naming a chapter is for a leader's discussion_starter.
import { z } from "zod";
import { PLUS_ACTION_NAMES } from "../companion/registry";
import { translateLanguage } from "../enums";

/** These work on the words the reader selected, so without a selection there is nothing to ask the model. */
const ON_SELECTION = ["word_lookup", "passage_analysis", "plain_english", "bilingual_paragraph"];

export const companionInput = z
  .object({
    action: z.enum(PLUS_ACTION_NAMES as [string, ...string[]]),
    bookId: z.string().min(1),
    readId: z.string().min(1).optional(),
    forChapterId: z.string().min(1).optional(),
    fromChapterId: z.string().min(1).optional(),
    threadId: z.string().min(1).optional(),
    message: z.string().max(4000).optional(),
    selection: z.object({ text: z.string().min(1).max(4000) }).optional(),
    targetLanguage: translateLanguage.optional(),
  })
  .refine((v) => !!v.selection || !ON_SELECTION.includes(v.action), {
    message: "Select some text first.",
    path: ["selection"],
  })
  .refine((v) => !!v.targetLanguage || v.action !== "bilingual_paragraph", {
    message: "Choose a language.",
    path: ["targetLanguage"],
  });
