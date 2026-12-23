// The delivery gate: a pure decision on what goes out for one notification now (a push, an email copy, or a wait until quiet hours
// end), from its type, the reader's notification_prefs, timezone and whether a phone is registered. In-app notifications always land.
// High-signal categories default on, noisy ones (reactions, poll activity) off, so an unconfigured reader is not spammed.

export type QuietHours = { start: string; end: string } | null | undefined;
export type NotificationPrefs = {
  categories?: Record<string, boolean>;
  /** What an email's unsubscribe link turns off; push is left as it is. */
  emailCategories?: Record<string, boolean>;
  /** Email copies even with a phone registered. */
  emailCopies?: boolean;
  /** HH:MM in the reader's zone: when the daily message goes. */
  dailyAt?: string;
  quietHours?: QuietHours;
};

export const DEFAULT_DAILY_AT = "08:00";

export const PUSH_CATEGORIES = [
  "reads",
  "club_replies",
  "meetings",
  "announcements",
  "follows",
  "reactions",
  "club_activity",
  "club_admin",
  "milestones",
  "messages",
] as const;
export type PushCategory = (typeof PUSH_CATEGORIES)[number];

const CATEGORY_DEFAULT: Record<PushCategory, boolean> = {
  reads: true,
  club_replies: true,
  meetings: true,
  announcements: true,
  follows: true,
  reactions: false, // noisy
  club_activity: false, // poll churn is noisy
  club_admin: true,
  milestones: true,
  messages: true,
};

const TYPE_TO_CATEGORY: Record<string, PushCategory> = {
  chapter_open: "reads",
  leader_note: "reads",
  read_starting: "reads",
  seat_confirmed: "reads",
  seat_approved: "reads",
  seat_invited: "reads",
  payment_problem: "reads",
  read_changed: "reads",
  chapter_not_ready: "club_admin",
  read_cancelled: "reads", // codespell:ignore
  thread_reply: "club_replies",
  post_reply: "club_replies",
  mention: "club_replies",
  meeting_reminder: "meetings",
  announcement: "announcements",
  new_follower: "follows",
  reaction: "reactions",
  poll: "club_activity",
  club_request: "club_admin",
  club_approval: "club_admin",
  club_ownership: "club_admin",
  goal_met: "milestones",
  badge_earned: "milestones",
  message_request: "messages",
  message: "messages",
  money_back: "reads",
  gift_claimed: "reads",
  money_received: "club_admin",
  payout_problem: "club_admin",
  report_received: "club_admin",
  report_urgent: "club_admin",
};

export function pushCategoryFor(notificationType: string): PushCategory | null {
  return TYPE_TO_CATEGORY[notificationType] ?? null;
}

/** What a group says to everyone in it. The bell on a group quiets these; what touches a reader's own seat or money always comes. */
const GROUP_TALK = new Set([
  "announcement",
  "poll",
  "meeting_reminder",
  "thread_reply",
  "post_reply",
]);
const REPLIES = new Set(["thread_reply", "post_reply"]);

/** Whether a group's bell lets a notification of this type through. */
export function bellAllows(type: string, bell: string): boolean {
  if (bell === "all" || !GROUP_TALK.has(type)) return true;
  return bell === "replies" && REPLIES.has(type);
}

export function categoryEnabled(category: PushCategory, prefs?: NotificationPrefs | null): boolean {
  const override = prefs?.categories?.[category];
  if (typeof override === "boolean") return override;
  return CATEGORY_DEFAULT[category];
}

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h % 24) * 60 + (m % 60);
}

/** The zone itself, or UTC for a stored one Intl does not know. */
export function knownZone(timezone: string | null | undefined): string {
  if (!timezone) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return timezone;
  } catch {
    return "UTC";
  }
}

/** Local minutes-since-midnight in an IANA timezone; Intl, no tz database bundled. */
export function localMinutes(nowUtcMs: number, timezone: string): number {
  const format = (timeZone: string) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  let parts;
  try {
    parts = format(timezone).formatToParts(new Date(nowUtcMs));
  } catch {
    parts = format("UTC").formatToParts(new Date(nowUtcMs)); // a stored zone Intl does not know
  }
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return h * 60 + m;
}

export function inQuietHours(nowUtcMs: number, timezone: string, quiet: QuietHours): boolean {
  if (!quiet?.start || !quiet?.end) return false;
  const now = localMinutes(nowUtcMs, timezone);
  const start = hhmmToMinutes(quiet.start);
  const end = hhmmToMinutes(quiet.end);
  if (start === end) return false;
  // Window wraps past midnight when start > end (e.g. 22:00 -> 07:00).
  return start < end ? now >= start && now < end : now >= start || now < end;
}

/** The first moment at or after `nowUtcMs` that is outside the quiet window; `nowUtcMs` itself when it already is. */
export function quietEndsAt(nowUtcMs: number, timezone: string, quiet: QuietHours): number {
  if (!inQuietHours(nowUtcMs, timezone, quiet)) return nowUtcMs;
  const now = localMinutes(nowUtcMs, timezone);
  const wait = (hhmmToMinutes(quiet!.end) - now + 1440) % 1440;
  const startOfMinute = nowUtcMs - (nowUtcMs % 60_000);
  // A clock change inside the window can leave the result an hour short; the sweep then finds it still quiet and waits again.
  return startOfMinute + wait * 60_000;
}

/** The last time the reader's clock showed their chosen daily time. */
export function dailyTimeLastCame(
  nowUtcMs: number,
  timezone: string,
  prefs: NotificationPrefs | null | undefined,
): number {
  const at = hhmmToMinutes(prefs?.dailyAt ?? DEFAULT_DAILY_AT);
  const since = (localMinutes(nowUtcMs, timezone) - at + 1440) % 1440;
  return nowUtcMs - since * 60_000;
}

/** Whether the reader's daily message is due: their clock is within `windowMinutes` after their chosen time. */
export function dailyMessageDue(
  nowUtcMs: number,
  timezone: string,
  prefs: NotificationPrefs | null | undefined,
  windowMinutes: number,
): boolean {
  return nowUtcMs - dailyTimeLastCame(nowUtcMs, timezone, prefs) < windowMinutes * 60_000;
}

/** A paid seat's trouble and a canceled read are mailed whatever the reader switched off: money and access depend on them. */
const ALWAYS_EMAILED = new Set([
  "payment_problem",
  "read_cancelled", // codespell:ignore
  "money_back",
  "payout_problem",
  "report_received",
  "report_urgent",
]);
/** A child may be at risk: sent to the phone at once, whatever the admin's switches and quiet hours say. */
const AT_ONCE = "report_urgent";

export type DeliveryPlan =
  | { action: "send"; category: PushCategory; push: boolean; email: boolean }
  | { action: "wait"; until: number }
  | { action: "skip"; reason: "unknown_category" | "category_off" };

export function planDelivery(input: {
  notificationType: string;
  prefs?: NotificationPrefs | null;
  timezone?: string | null;
  nowUtcMs: number;
  hasPushToken: boolean;
  /** Held long enough: send now even in quiet hours (quiet hours that never end would hold a row for good). */
  overdue?: boolean;
}): DeliveryPlan {
  const { prefs, hasPushToken, nowUtcMs } = input;
  const category = pushCategoryFor(input.notificationType);
  if (!category) return { action: "skip", reason: "unknown_category" };
  const always = ALWAYS_EMAILED.has(input.notificationType);
  const atOnce = input.notificationType === AT_ONCE;
  const on = atOnce || categoryEnabled(category, prefs);
  if (!on && !always) return { action: "skip", reason: "category_off" };
  const timezone = input.timezone ?? "UTC";
  if (!atOnce && !input.overdue && inQuietHours(nowUtcMs, timezone, prefs?.quietHours)) {
    return { action: "wait", until: quietEndsAt(nowUtcMs, timezone, prefs?.quietHours) };
  }
  const wantsEmail =
    (!hasPushToken || prefs?.emailCopies === true) && prefs?.emailCategories?.[category] !== false;
  return { action: "send", category, push: on && hasPushToken, email: always || wantsEmail };
}
