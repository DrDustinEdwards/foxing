// The one shape a note is saved with (SaveNoteInput in @foxing/types): POST /annotations and the `annotation` payload of POST /sync.
import { z } from "zod";
import { annotationType, highlightColor } from "../enums";
import { locator } from "./annotation";

const noteVisibility = z.enum(["private", "read", "public"]);
/** A quote typed from the reader's own copy, with no position to hold it. */
const TYPED_QUOTE = 300;

export const saveNoteInput = z
  .object({
    id: z.string().min(1).max(64),
    type: annotationType,
    bookId: z.string().min(1).nullable(),
    visibility: noteVisibility.optional(),
    readId: z.string().min(1).optional(),
    chapterId: z.string().min(1).optional(),
    locator: locator.nullable().optional(),
    quote: z.string().max(20000).optional(),
    body: z.string().max(20000).optional(),
    color: highlightColor.optional(),
    parentId: z.string().min(1).optional(),
    containsSpoilers: z.boolean().optional(),
    sourceTitle: z.string().max(500).optional(),
  })
  .refine((v) => v.type !== "highlight" || !!v.color, {
    message: "A highlight needs a color.",
    path: ["color"],
  })
  .refine((v) => v.type !== "comment" || !!v.body?.trim(), {
    message: "A comment needs some words.",
    path: ["body"],
  })
  .refine((v) => !!v.locator || (v.quote?.length ?? 0) <= TYPED_QUOTE, {
    message: `A typed quote is ${TYPED_QUOTE} characters at most.`,
    path: ["quote"],
  })
  .refine((v) => !v.locator || !v.chapterId, {
    message: "A note with a position does not name its chapter.",
    path: ["chapterId"],
  })
  .refine((v) => (v.visibility === "read") === !!v.readId || !!v.parentId, {
    message: "A note shared with a read names that read, and no other note does.",
    path: ["readId"],
  });
export type SaveNoteInput = z.infer<typeof saveNoteInput>;

export const updateNoteInput = z.object({
  body: z.string().max(20000).nullable().optional(),
  color: highlightColor.optional(),
  visibility: noteVisibility.optional(),
  readId: z.string().min(1).optional(),
  containsSpoilers: z.boolean().optional(),
});
export type UpdateNoteInput = z.infer<typeof updateNoteInput>;

export const removeInput = z.object({ reason: z.string().trim().max(500).optional() });
export const pinInput = z.object({ on: z.boolean() });
