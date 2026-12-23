import { LEADER_REACTION, POST_REACTIONS } from "@foxing/types";
import { z } from "zod";
import { webUrl } from "./web-url";
import { diaryVisibility, reactionTarget, reportReason, reportTarget } from "../enums";

// diary_entries is THE review + rating home. rating_half is 1-10 halves (0.5-5 stars);
// omit for a review-only entry. Re-reads are allowed, so there is no per-book uniqueness.

/** Epoch ms, not ahead of the clock by more than a day: a phone may be a day ahead by its time zone. */
export const pastMs = z
  .number()
  .int()
  .refine((ms) => ms <= Date.now() + 86_400_000, "That date has not come yet.");

export const createDiaryInput = z.object({
  bookId: z.string().min(1),
  logDate: pastMs.optional(), // defaults to now in the domain
  ratingHalf: z.number().int().min(1).max(10).nullable().optional(),
  review: z.string().max(20000).nullable().optional(),
  containsSpoilers: z.boolean().optional(),
  visibility: diaryVisibility.optional(), // defaults to private
});
export type CreateDiaryInput = z.infer<typeof createDiaryInput>;

export const updateDiaryInput = z
  .object({
    logDate: pastMs.optional(),
    ratingHalf: z.number().int().min(1).max(10).nullable().optional(),
    review: z.string().max(20000).nullable().optional(),
    containsSpoilers: z.boolean().optional(),
    visibility: diaryVisibility.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "no fields to update" });
export type UpdateDiaryInput = z.infer<typeof updateDiaryInput>;

export const createListInput = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(4000).nullable().optional(),
  coverUrl: webUrl().nullable().optional(),
  isPublic: z.boolean().optional(),
});

export const updateListInput = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(4000).nullable().optional(),
    coverUrl: webUrl().nullable().optional(),
    isPublic: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "no fields to update" });

export const addListBookInput = z.object({
  bookId: z.string().min(1),
  position: z.number().int().min(0).max(100000).optional(),
  note: z.string().max(2000).nullable().optional(),
});

// Generic like/reaction; kind defaults to 'like' (no emoji in UI).

export const reactionInput = z.object({
  targetType: reactionTarget,
  targetId: z.string().min(1),
  kind: z.enum([...POST_REACTIONS, LEADER_REACTION]).optional(), // defaults to 'like'
});
export type ReactionInput = z.infer<typeof reactionInput>;

export const peopleQuery = z.object({
  list: z.enum(["following", "followers", "close"]),
  cursor: z.string().optional(),
});

export const createReportInput = z.object({
  targetType: reportTarget,
  targetId: z.string().min(1),
  reason: reportReason,
  note: z.string().trim().max(500).optional(),
});
export type CreateReportInput = z.infer<typeof createReportInput>;

/** A one-to-one message: words only, and short. */
const messageBody = z.string().trim().min(1).max(2000);
export const sendMessageInput = z.object({ body: messageBody });
export const startMessageInput = z.object({ toUserId: z.string().min(1), body: messageBody });
export const messagesOnInput = z.object({ on: z.boolean() });
