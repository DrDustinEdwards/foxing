// The one shape a note is saved with (SaveNoteInput in @foxing/types): POST /annotations and the `annotation` payload of POST /sync.
import { z } from "zod";
import { annotationType, highlightColor } from "../enums";
import { locator } from "./annotation";

const noteVisibility = z.enum(["private", "friends", "read", "public"]);
/** A quote typed from the reader's own copy, with no position to hold it. */
const TYPED_QUOTE = 300;

const noteFields = {
  id: z.string().min(1).max(64),
  type: annotationType,
  bookId: z.string().min(1).nullable(),
  readId: z.string().min(1).optional(),
  chapterId: z.string().min(1).optional(),
  locator: locator.nullable().optional(),
  quote: z.string().max(20000).optional(),
  body: z.string().max(20000).optional(),
  color: highlightColor.optional(),
  parentId: z.string().min(1).optional(),
  containsSpoilers: z.boolean().optional(),
  sourceTitle: z.string().max(500).optional(),
};

type NoteShape = z.infer<z.ZodObject<typeof noteFields>> & { visibility?: string };

const noteRules = <T extends z.ZodType<NoteShape>>(shape: T) =>
  shape
    .refine((v) => v.type !== "highlight" || !!v.color, {
      message: "A highlight needs a color.",
      path: ["color"],
    })
    .refine((v) => v.type !== "comment" || !!v.body?.trim(), {
      message: "A comment needs some words.",
      path: ["body"],
    })
    // A commonplace entry is a passage copied out of the reader's own book, kept for themselves: it is never shared, so it runs long.
    .refine(
      (v) => !!v.locator || v.type === "commonplace" || (v.quote?.length ?? 0) <= TYPED_QUOTE,
      {
        message: `A typed quote is ${TYPED_QUOTE} characters at most.`,
        path: ["quote"],
      },
    )
    .refine((v) => !v.locator || !v.chapterId, {
      message: "A note with a position does not name its chapter.",
      path: ["chapterId"],
    })
    .refine((v) => (v.visibility === "read") === !!v.readId || !!v.parentId, {
      message: "A note shared with a read names that read, and no other note does.",
      path: ["readId"],
    });

export const saveNoteInput = noteRules(
  z.object({ ...noteFields, visibility: noteVisibility.optional() }),
);
/** From a phone's queue: a visibility this server no longer knows is kept, as private, never refused. */
export const queuedNoteInput = noteRules(
  z.object({ ...noteFields, visibility: z.string().max(20).optional() }),
);
export type SaveNoteInput = z.infer<typeof queuedNoteInput>;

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
