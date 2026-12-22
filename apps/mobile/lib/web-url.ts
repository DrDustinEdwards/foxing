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

/** The link that admits a reader to a club: the invite link when the club has a code to give, else its page. */
export function clubInviteUrl(club: {
  id: string;
  slug?: string | null;
  joinCode?: string | null;
}) {
  return club.joinCode
    ? `foxing.app/join/${club.joinCode}`
    : `foxing.app/reads/${club.slug ?? club.id}`;
}

/** A book club's own page on the website, for a share. A read's stays foxing.app/reads/<slug>. */
export const bookClubUrl = (club: { id: string; slug?: string | null }) =>
  `foxing.app/clubs/${club.slug ?? club.id}`;

/** Where an invite code waits while the person signs in (AsyncStorage); the root layout returns them to it once. */
export const PENDING_JOIN_KEY = "pending_join_code";

/** The invite code in what a reader typed or pasted: a bare code or an invite link. */
export function inviteCodeFrom(text: string): string {
  // What follows ? or # is tracking a share added, never the code.
  const parts = (text.trim().split(/[?#]/)[0] ?? "").split("/").filter(Boolean);
  return (parts[parts.length - 1] ?? "").toUpperCase();
}
