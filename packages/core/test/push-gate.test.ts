// The delivery gate. planDelivery is pure; nowUtcMs + timezone are injected so quiet-hours math is deterministic. Covers category
// overrides, quiet hours (the wrap past midnight, timezone conversion, and waiting rather than dropping), email copies and unknown
// categories. In-app notifications always land; this gate only governs the push and the email.
import { describe, expect, it } from "vitest";
import {
  categoryEnabled,
  dailyMessageDue,
  inQuietHours,
  planDelivery,
  quietEndsAt,
} from "../src/domain/push";

// A fixed UTC instant: 2026-01-15T03:00:00Z (03:00 UTC).
const UTC_0300 = Date.UTC(2026, 0, 15, 3, 0, 0);

describe("category overrides", () => {
  it("an explicit user override beats the default", () => {
    expect(categoryEnabled("reactions", { categories: { reactions: true } })).toBe(true);
    expect(categoryEnabled("club_replies", { categories: { club_replies: false } })).toBe(false);
  });
});

describe("quiet hours", () => {
  it("no quiet window configured -> never quiet", () => {
    expect(inQuietHours(UTC_0300, "UTC", null)).toBe(false);
  });
  it("simple daytime window (09:00-17:00) at 03:00 UTC is outside", () => {
    expect(inQuietHours(UTC_0300, "UTC", { start: "09:00", end: "17:00" })).toBe(false);
  });
  it("wrap-past-midnight window (22:00-07:00) at 03:00 UTC is inside", () => {
    expect(inQuietHours(UTC_0300, "UTC", { start: "22:00", end: "07:00" })).toBe(true);
  });
  it("respects timezone: 03:00 UTC is 22:00 in New York (inside 22:00-07:00)", () => {
    // America/New_York is UTC-5 in January, so 03:00Z = 22:00 local.
    expect(inQuietHours(UTC_0300, "America/New_York", { start: "22:00", end: "07:00" })).toBe(true);
  });
  it("same timezone but a daytime window is outside at 22:00 local", () => {
    expect(inQuietHours(UTC_0300, "America/New_York", { start: "08:00", end: "20:00" })).toBe(
      false,
    );
  });
});

describe("planDelivery", () => {
  const base = { timezone: "UTC", nowUtcMs: UTC_0300, hasPushToken: true };
  it("suppresses a default-off category", () => {
    expect(planDelivery({ notificationType: "reaction", ...base })).toEqual({
      action: "skip",
      reason: "category_off",
    });
  });
  it("suppresses an unknown notification type", () => {
    expect(planDelivery({ notificationType: "mystery", ...base })).toEqual({
      action: "skip",
      reason: "unknown_category",
    });
  });
  it("pushes to a phone and sends no email copy unless asked", () => {
    expect(planDelivery({ notificationType: "chapter_open", ...base })).toMatchObject({
      action: "send",
      category: "reads",
      push: true,
      email: false,
    });
    expect(
      planDelivery({ notificationType: "chapter_open", ...base, prefs: { emailCopies: true } }),
    ).toMatchObject({ push: true, email: true });
  });
  it("emails a reader with no phone, until they unsubscribe from that category", () => {
    const noPhone = { ...base, hasPushToken: false };
    expect(planDelivery({ notificationType: "post_reply", ...noPhone })).toMatchObject({
      push: false,
      email: true,
    });
    expect(
      planDelivery({
        notificationType: "post_reply",
        ...noPhone,
        prefs: { emailCategories: { club_replies: false } },
      }),
    ).toMatchObject({ push: false, email: false });
  });
  it("always emails a payment problem and a canceled read, even unsubscribed or switched off", () => {
    const prefs = { categories: { reads: false }, emailCategories: { reads: false } };
    const always = ["payment_problem", "read_cancelled"]; // codespell:ignore
    for (const notificationType of always)
      expect(planDelivery({ notificationType, ...base, prefs })).toMatchObject({
        action: "send",
        push: false,
        email: true,
      });
    expect(planDelivery({ notificationType: "chapter_open", ...base, prefs })).toEqual({
      action: "skip",
      reason: "category_off",
    });
  });
  it("waits for quiet hours to end instead of dropping", () => {
    // 03:00 UTC inside 22:00-07:00: four hours to go.
    expect(
      planDelivery({
        notificationType: "chapter_open",
        ...base,
        prefs: { quietHours: { start: "22:00", end: "07:00" } },
      }),
    ).toEqual({ action: "wait", until: UTC_0300 + 4 * 60 * 60 * 1000 });
  });
});

describe("quietEndsAt", () => {
  it("is now when it is not quiet", () => {
    expect(quietEndsAt(UTC_0300, "UTC", { start: "09:00", end: "17:00" })).toBe(UTC_0300);
  });
  it("is the window's end in the reader's own zone", () => {
    // 03:00 UTC is 22:00 in New York; 07:00 there is 12:00 UTC.
    expect(quietEndsAt(UTC_0300, "America/New_York", { start: "22:00", end: "07:00" })).toBe(
      Date.UTC(2026, 0, 15, 12, 0, 0),
    );
  });
});

describe("dailyMessageDue", () => {
  it("is due for the half hour after the reader's time, 08:00 by default, in their zone", () => {
    const at = (h: number, m: number) => Date.UTC(2026, 0, 15, h, m, 0);
    expect(dailyMessageDue(at(8, 0), "UTC", null, 30)).toBe(true);
    expect(dailyMessageDue(at(8, 29), "UTC", null, 30)).toBe(true);
    expect(dailyMessageDue(at(8, 30), "UTC", null, 30)).toBe(false);
    expect(dailyMessageDue(at(7, 59), "UTC", null, 30)).toBe(false);
    // 13:10 UTC is 08:10 in New York.
    expect(dailyMessageDue(at(13, 10), "America/New_York", null, 30)).toBe(true);
    expect(dailyMessageDue(at(21, 5), "UTC", { dailyAt: "21:00" }, 30)).toBe(true);
    // A window that crosses midnight.
    expect(dailyMessageDue(at(0, 10), "UTC", { dailyAt: "23:50" }, 30)).toBe(true);
  });
});
