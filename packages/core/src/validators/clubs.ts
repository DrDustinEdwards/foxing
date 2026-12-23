import { z } from "zod";
import { webUrl } from "./web-url";
import { clubThreadType, meetingKind, meetingRepeat, meetingType, pollType, rsvpStatus } from "../enums";

export const muteMemberInput = z.object({
  // minutes from now; omit or 0 to unmute.
  minutes: z
    .number()
    .int()
    .min(0)
    .max(60 * 24 * 365),
});
export type MuteMemberInput = z.infer<typeof muteMemberInput>;

export const banMemberInput = z.object({
  reason: z.string().trim().max(500).optional(),
});
export type BanMemberInput = z.infer<typeof banMemberInput>;

export const createThreadInput = z.object({
  type: clubThreadType.optional(),
  title: z.string().min(1).max(240),
  bookId: z.string().min(1).optional(),
  hasSpoilers: z.boolean().optional(),
  expiresAt: z.number().int().optional(), // epoch ms, announcements
  body: z.string().min(1).max(20000).optional(),
});
export type CreateThreadInput = z.infer<typeof createThreadInput>;

export const createPostInput = z.object({
  content: z.string().min(1).max(20000),
  parentPostId: z.string().min(1).optional(),
  hasSpoiler: z.boolean().optional(),
  /** From POST /posts/photos: the one picture the post carries. */
  imageKey: z.string().min(1).max(200).optional(),
});
export type CreatePostInput = z.infer<typeof createPostInput>;

export const shareRatingInput = z.object({
  ratingHalf: z.number().int().min(1).max(10),
  share: z.boolean(),
});

export const editPostInput = createPostInput.omit({ parentPostId: true, imageKey: true });

export const removePostInput = z.object({
  reason: z.string().max(500).optional(),
});
export type RemovePostInput = z.infer<typeof removePostInput>;

const pollOptionInput = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(240),
  bookId: z.string().min(1).optional(),
  startsAt: z.number().int().optional(), // a date choice, epoch ms
});

export const createPollInput = z
  .object({
    title: z.string().min(1).max(240),
    description: z.string().max(4000).optional(),
    pollType: pollType.optional(),
    maxChoices: z.number().int().min(2).max(20).optional(),
    options: z.array(pollOptionInput).min(2).max(20),
    closesAt: z.number().int().optional(), // epoch ms
  })
  .refine((v) => !v.maxChoices || (v.pollType ?? "single") === "single", {
    message: "Pick several is not a ranked poll.",
    path: ["maxChoices"],
  })
  .refine((v) => new Set(v.options.map((o) => o.id)).size === v.options.length, {
    message: "option ids must be unique",
    path: ["options"],
  });
export type CreatePollInput = z.infer<typeof createPollInput>;

export const votePollInput = z.object({
  // Ordered option ids. Single-choice polls send exactly one; IRV sends a ranking.
  ranks: z.array(z.string().min(1)).min(1).max(20),
});
export type VotePollInput = z.infer<typeof votePollInput>;

const meetingFields = {
  title: z.string().min(1).max(240),
  description: z.string().max(4000).nullable(),
  meetingDate: z.number().int(), // epoch ms
  endDate: z.number().int().nullable(),
  meetingType,
  locationName: z.string().max(240).nullable(),
  locationAddress: z.string().max(500).nullable(),
  locationUrl: webUrl().nullable(),
  rsvpLimit: z.number().int().positive().max(100000).nullable(),
  /** A member who hosts this meeting and may change it. */
  hostId: z.string().min(1).nullable(),
  /** What it discusses: a read of the club (in a read, the read itself) and a run of its chapters. */
  discussesReadId: z.string().min(1).nullable(),
  fromChapterId: z.string().min(1).nullable(),
  toChapterId: z.string().min(1).nullable(),
};
const meetingShape = z.object(meetingFields).partial();
export const createMeetingInput = meetingShape
  .required({ title: true, meetingDate: true })
  .extend({
    repeat: meetingRepeat.optional(),
    kind: meetingKind.optional(),
    /** Hold it in a Foxing video room; set when the meeting is made. */
    videoRoom: z.boolean().optional(),
  });
export type CreateMeetingInput = z.infer<typeof createMeetingInput>;

/** `following` also changes the later meetings of the same repeat; a new date moves each of them by as much. */
const meetingScope = z.enum(["one", "following"]).optional();
export const updateMeetingInput = meetingShape.extend({ scope: meetingScope });
export type UpdateMeetingInput = z.infer<typeof updateMeetingInput>;
export const cancelMeetingInput = z.object({ scope: meetingScope });

export const removeFromRoomInput = z.object({ userId: z.string().min(1) });
const cents = z.number().int().min(100).max(1_000_000);
/** A meeting's ticket price, or a cost the people coming share and what it was for. Null or absent clears it. */
export const meetingMoneyInput = z.object({
  priceCents: cents.nullable().optional(),
  costCents: cents.nullable().optional(),
  costNote: z.string().trim().max(120).nullable().optional(),
});
export const giveInput = z.object({ amountCents: z.number().int() });
export const seesMoneyInput = z.object({ seesMoney: z.boolean() });

export const rsvpInput = z.object({
  status: rsvpStatus,
  bringing: z.string().trim().max(200).nullable().optional(),
});
export const attendanceInput = z.object({ userId: z.string().min(1), attended: z.boolean() });
export type RsvpInput = z.infer<typeof rsvpInput>;
