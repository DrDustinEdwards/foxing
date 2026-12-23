// The values of every text-enum column, as zod enums. A list a screen needs too is declared in @foxing/types.
import { GROUP_BELLS, HIGHLIGHT_COLORS, REACTION_TARGETS, REPORT_TARGETS } from "@foxing/types";
import { z } from "zod";

const tuple = <T extends readonly [string, ...string[]]>(v: T) => v;

export const sourceType = z.enum(["catalog", "community", "upload", "release"]);

export const pacing = z.enum(["slow", "medium", "fast"]);

export const subscriptionTier = z.enum(["free", "plus"]);

export const userBookStatus = z.enum(["want", "reading", "finished", "paused", "abandoned"]);
export type UserBookStatus = z.infer<typeof userBookStatus>;
export const librarySort = z.enum(["updated", "title", "author", "finished"]);

export const diaryVisibility = z.enum(["private", "friends", "public"]);

export const goalType = z.enum(["books"]);
export const goalPeriod = z.enum(["year", "month", "week"]);

export const annotationTypeValues = tuple([
  "highlight",
  "note",
  "bookmark",
  "comment",
  "commonplace",
] as const);
export const annotationType = z.enum(annotationTypeValues);
export type AnnotationType = z.infer<typeof annotationType>;

// `club` is on notes from before reads; no write takes it.
export const noteVisibility = z.enum(["private", "friends", "read", "public"]);
export type NoteVisibility = z.infer<typeof noteVisibility>;

export const highlightColor = z.enum(HIGHLIGHT_COLORS);
export type { HighlightColor } from "@foxing/types";

export const reactionTarget = z.enum(REACTION_TARGETS);

export const clubVisibility = z.enum(["public", "private"]);

export const clubMemberStatus = z.enum([
  "active",
  "invited",
  "requested",
  "waitlisted",
  "pending_payment",
  "past_due",
  "ended",
  "banned",
  "left",
]);
export type ClubMemberStatus = z.infer<typeof clubMemberStatus>;

export const clubMemberRole = z.enum(["owner", "moderator", "member"]);
export type ClubMemberRole = z.infer<typeof clubMemberRole>;

export const clubThreadType = z.enum(["discussion", "announcement"]);

export const pollType = z.enum(["single", "irv"]);

export const meetingType = z.enum(["virtual", "in_person", "hybrid"]);
export const meetingKind = z.enum(["meeting", "reading_hour", "writing_hour"]);
export const groupBell = z.enum(GROUP_BELLS);
export type GroupBell = z.infer<typeof groupBell>;
/** A repeat makes this meeting and the next three. */
export const meetingRepeat = z.enum(["weekly", "biweekly", "monthly"]);
export const rsvpStatus = z.enum(["going", "maybe", "not_going"]);

export const reportTarget = z.enum(REPORT_TARGETS);

export type ReportTarget = z.infer<typeof reportTarget>;

/** Only Foxing's admins see or answer a report with this reason; a club's leaders never do. */
export const CHILD_SAFETY = "child_safety";
export const reportReasonValues = tuple([
  "spam",
  "harassment",
  "hate",
  "sexual",
  CHILD_SAFETY,
  "other",
] as const);
export const reportReason = z.enum(reportReasonValues);

export const pushPlatform = z.enum(["ios", "android"]);

// Emitted only by the core event emitter; add a value when a new emit() call needs it.
export const activityType = z.enum([
  "started_book",
  "finished_book",
  "rated",
  "reviewed",
  "highlighted",
  "joined_club",
  "list_created",
  "profile_onboarded",
]);
export type ActivityType = z.infer<typeof activityType>;

export const notificationType = z.enum([
  "new_follower",
  "club_request",
  "club_approval",
  "club_ownership",
  "thread_reply",
  "post_reply",
  "mention",
  "poll",
  "meeting_reminder",
  "announcement",
  "reaction",
  "goal_met",
  "chapter_open",
  "leader_note",
  "read_starting",
  "seat_confirmed",
  "seat_invited",
  "payment_problem",
  "read_changed",
  "chapter_not_ready",
  "read_cancelled", // codespell:ignore
  "message_request",
  "message",
  "money_back",
  "money_received",
  "gift_claimed",
  "payout_problem",
  "report_received",
  "report_urgent",
]);
export type NotificationType = z.infer<typeof notificationType>;

/** The languages Translate offers. The name goes into the system prompt, so it is one of these, never free text a reader could write instructions in. */
export const translateLanguageValues = tuple([
  "English",
  "Spanish",
  "French",
  "German",
  "Italian",
  "Japanese",
  "Mandarin",
] as const);
export const translateLanguage = z.enum(translateLanguageValues);
