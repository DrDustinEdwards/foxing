import { z } from "zod";
import { PUSH_CATEGORIES } from "../domain/push";
import { pushPlatform } from "../enums";

export const pushRegisterInput = z.object({
  // The two bracketed forms Expo's own server SDK accepts (isExpoPushToken): anything else could never be delivered.
  token: z
    .string()
    .max(256)
    .regex(/^Expo(nent)?PushToken\[[^\]\s]+\]$/),
  platform: pushPlatform, // ios | android
});
export type PushRegisterInput = z.infer<typeof pushRegisterInput>;

// notification_prefs (json on profiles): per-category booleans for the alert and for its email copy, the daily message's time and quiet
// hours, both in the profile timezone as a 24-hour HH:MM (zod's ISO time without seconds, so 99:99 is refused). A field left out keeps
// what is stored, so an app that knows only categories and quiet hours changes nothing else.
const hhmm = z.iso.time({ precision: -1 });
const categoryFlags = z.partialRecord(z.enum(PUSH_CATEGORIES), z.boolean());
export const notificationPrefsInput = z.object({
  categories: categoryFlags.optional(),
  emailCategories: categoryFlags.optional(),
  emailCopies: z.boolean().optional(),
  dailyAt: hhmm.optional(),
  quietHours: z.object({ start: hhmm, end: hhmm }).nullable().optional(),
});
export type NotificationPrefsInput = z.infer<typeof notificationPrefsInput>;

// POST /notifications/read: { ids } marks those (one page fits one D1 IN list); `{}` or { all: true } marks every one (mobile builds before { all: true } still send `{}`).
// Any other body is a 422 that changes nothing.
export const markNotificationsReadInput = z.union([
  z.strictObject({ ids: z.array(z.string().min(1).max(64)).min(1).max(90) }),
  z.strictObject({ all: z.literal(true).optional() }),
]);
export type MarkNotificationsReadInput = z.infer<typeof markNotificationsReadInput>;
