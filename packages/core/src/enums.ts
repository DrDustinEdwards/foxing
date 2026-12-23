// Single source of truth for every text-enum column; each `*Values` tuple feeds a zod enum and Drizzle column typing.
import { z } from "zod";

const tuple = <T extends readonly [string, ...string[]]>(v: T) => v;

export const sourceTypeValues = tuple(["catalog", "community", "upload", "release"] as const);
export const sourceType = z.enum(sourceTypeValues);
export type SourceType = z.infer<typeof sourceType>;

export const pacingValues = tuple(["slow", "medium", "fast"] as const);
export const pacing = z.enum(pacingValues);

export const subscriptionTierValues = tuple(["free", "plus"] as const);
export const subscriptionTier = z.enum(subscriptionTierValues);
export type SubscriptionTier = z.infer<typeof subscriptionTier>;

export const userBookStatusValues = tuple([
  "want",
  "reading",
  "finished",
  "paused",
  "abandoned",
] as const);
export const userBookStatus = z.enum(userBookStatusValues);
export type UserBookStatus = z.infer<typeof userBookStatus>;

export const diaryVisibilityValues = tuple(["private", "friends", "public"] as const);
export const diaryVisibility = z.enum(diaryVisibilityValues);

export const goalTypeValues = tuple(["books", "pages", "minutes"] as const);
export const goalType = z.enum(goalTypeValues);
export const goalPeriodValues = tuple(["year", "month", "week"] as const);
export const goalPeriod = z.enum(goalPeriodValues);

export const annotationTypeValues = tuple([
  "highlight",
  "note",
  "bookmark",
  "comment",
  "commonplace",
] as const);
export const annotationType = z.enum(annotationTypeValues);
export type AnnotationType = z.infer<typeof annotationType>;

export const annotationVisibilityValues = tuple(["private", "friends", "club", "public"] as const);
export const annotationVisibility = z.enum(annotationVisibilityValues);
export type AnnotationVisibility = z.infer<typeof annotationVisibility>;

// The 7 semantic highlight colors; keys match the mobile palette so annotations.color round-trips web <-> mobile.
export const highlightColorValues = tuple([
  "amber",
  "auburn",
  "yellow",
  "sage",
  "cobalt",
  "crimson",
  "purple",
] as const);
export const highlightColor = z.enum(highlightColorValues);
export type HighlightColor = z.infer<typeof highlightColor>;

export const reactionTargetValues = tuple([
  "annotation",
  "club_post",
  "club_thread",
  "diary_entry",
  "reading_list",
  "journal_post",
] as const);
export const reactionTarget = z.enum(reactionTargetValues);

export const saveTargetValues = tuple([
  "annotation",
  "club_post",
  "club_thread",
  "journal_post",
  "reading_list",
  "book",
] as const);
export const saveTarget = z.enum(saveTargetValues);

export const clubVisibilityValues = tuple(["public", "private"] as const);
export const clubVisibility = z.enum(clubVisibilityValues);

export const clubMemberStatusValues = tuple([
  "active",
  "invited",
  "requested",
  "waitlisted",
  "pending_payment",
  "past_due",
  "ended",
  "banned",
  "left",
] as const);
export const clubMemberStatus = z.enum(clubMemberStatusValues);
export type ClubMemberStatus = z.infer<typeof clubMemberStatus>;

export const clubMemberRoleValues = tuple(["owner", "moderator", "member"] as const);
export const clubMemberRole = z.enum(clubMemberRoleValues);
export type ClubMemberRole = z.infer<typeof clubMemberRole>;

export const clubThreadTypeValues = tuple(["discussion", "announcement"] as const);
export const clubThreadType = z.enum(clubThreadTypeValues);

export const pollTypeValues = tuple(["single", "irv"] as const);
export const pollType = z.enum(pollTypeValues);

export const meetingTypeValues = tuple(["virtual", "in_person", "hybrid"] as const);
export const meetingType = z.enum(meetingTypeValues);
export const meetingKindValues = tuple(["meeting", "reading_hour", "writing_hour"] as const);
export const meetingKind = z.enum(meetingKindValues);
export const groupBell = z.enum(["all", "replies", "off"]);
export type GroupBell = z.infer<typeof groupBell>;
export const rsvpStatusValues = tuple(["going", "maybe", "not_going"] as const);
/** A repeat makes this meeting and the next three. */
export const meetingRepeat = z.enum(["weekly", "biweekly", "monthly"]);
export const rsvpStatus = z.enum(rsvpStatusValues);

export const reportTargetValues = tuple([
  "club_post",
  "club_thread",
  "annotation",
  "profile",
  "book_review",
  "reader_list",
  "ai_answer", // a companion answer, reported by the reader it was written for
  "read", // the read itself: it is about its leader, so it goes to the admin alone
  "video_call", // a person in a meeting's video room; the id is "<meeting id>:<their user id>"
  "message", // a one-to-one message, reported by the reader it was sent to: it goes to the admin alone
] as const);
export const reportTarget = z.enum(reportTargetValues);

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

export const reportStatusValues = tuple(["open", "actioned", "dismissed"] as const);
export const reportStatus = z.enum(reportStatusValues);

export const pushPlatformValues = tuple(["ios", "android"] as const);
export const pushPlatform = z.enum(pushPlatformValues);

export const companionRoleValues = tuple(["user", "assistant"] as const);
export const companionRole = z.enum(companionRoleValues);

// Emitted only by the core event emitter; add a value when a new emit() call needs it.
export const activityTypeValues = tuple([
  "started_book",
  "finished_book",
  "rated",
  "reviewed",
  "highlighted",
  "badge_earned",
  "joined_club",
  "list_created",
  "profile_onboarded",
] as const);
export const activityType = z.enum(activityTypeValues);
export type ActivityType = z.infer<typeof activityType>;

export const notificationTypeValues = tuple([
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
  "badge_earned",
  "goal_met",
  "chapter_open",
  "leader_note",
  "read_starting",
  "seat_confirmed",
  "seat_approved",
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
] as const);
export const notificationType = z.enum(notificationTypeValues);
export type NotificationType = z.infer<typeof notificationType>;
