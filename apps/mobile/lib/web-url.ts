/** The Foxing this build talks to; a preview build names its own. */
export const API_URL = process.env.EXPO_PUBLIC_API_URL || "https://foxing.app";

/** A page of its website. */
export const webPage = (path: string) => `${API_URL}/${path}`;

/** The URL when it is an http(s) link, else null: an `openURL` or a saved link never takes another scheme (tel:, intent:, file:). */
export function webUrlOrNull(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const { protocol } = new URL(value.trim());
    return protocol === "https:" || protocol === "http:" ? value.trim() : null;
  } catch {
    return null;
  }
}

/** Stripe's own page for a leader's payouts, or null: the payouts screen opens nothing else. */
export function stripeUrlOrNull(value: string | null | undefined): string | null {
  const url = webUrlOrNull(value);
  if (!url || !url.startsWith("https:")) return null;
  const { hostname } = new URL(url);
  return hostname === "stripe.com" || hostname.endsWith(".stripe.com") ? url : null;
}

/** Where an invite code waits while the person signs in (AsyncStorage); the root layout returns them to it once. */
export const PENDING_JOIN_KEY = "pending_join_code";

/** The invite code in what a reader typed or pasted: a bare code or an invite link. */
export function inviteCodeFrom(text: string): string {
  // What follows ? or # is tracking a share added, never the code.
  const parts = (text.trim().split(/[?#]/)[0] ?? "").split("/").filter(Boolean);
  return (parts[parts.length - 1] ?? "").toUpperCase();
}
