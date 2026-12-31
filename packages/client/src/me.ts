// The reader's own account. A write refetches what it changed: "me", and the public profile where that shows it.
import type * as W from "@foxing/types";
import { useQuery } from "@tanstack/react-query";
import { useDebounced } from "capsomer/react/form-hooks";
import { useEffect, useRef } from "react";
import { path, qs } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { patch, useSeededQuery } from "capsomer/react/data";
import { useWrite } from "./query";
import { normalizeUsername, isValidUsername } from "./username";

export function useMe<S extends W.Me | undefined = undefined>(seed?: S, enabled = true) {
  const api = useApi();
  return useSeededQuery({ queryKey: keys.me, queryFn: () => api.get<W.Me>("/me"), enabled }, seed);
}

function patchMe(update: (p: W.MyProfile) => W.MyProfile) {
  return patch<W.Me>(keys.me, (me) => (me.profile ? { ...me, profile: update(me.profile) } : me));
}

interface ProfileFields {
  displayName?: string | null;
  bio?: string | null;
  favoriteGenres?: string[];
  timezone?: string | null;
}

export function useUpdateMe() {
  const api = useApi();
  return useWrite<ProfileFields>({
    write: (fields) => api.patch("/me", { ...fields }),
    optimistic: (fields) => [patchMe((p) => ({ ...p, ...fields }))],
    invalidates: () => [keys.me, keys.profiles],
  });
}

/** Saves the device's zone when the account has none or another, so daily messages and quiet hours run on the reader's clock. */
export function useSavedTimezone(saved: string | null | undefined) {
  const { fire } = useUpdateMe();
  const sent = useRef<string | null>(null);
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    // Once a launch per zone: a refused save rolls the profile back and must not send again.
    if (saved === undefined || !zone || saved === zone || sent.current === zone) return;
    sent.current = zone;
    fire({ timezone: zone });
  }, [saved, fire]);
}

export function useOnboarding() {
  const api = useApi();
  return useQuery({
    queryKey: keys.onboarding,
    queryFn: () => api.get<W.OnboardingPage>("/me/onboarding"),
  });
}

export function useOnboard() {
  const api = useApi();
  return useWrite<{
    username: string;
    displayName?: string;
    timezone?: string;
    favoriteGenres?: string[];
  }>({
    write: (input) => api.post("/me/onboard", input),
    invalidates: () => [keys.me],
  });
}

/** How a username stands as it is typed. `unchecked`: the check failed, so the answer comes when it is saved. */
export type UsernameStatus = "same" | "invalid" | "checking" | "available" | "taken" | "unchecked";

/** `own` is the name the reader has now. */
export function useUsernameStatus(typed: string, own?: string, delayMs = 400): UsernameStatus {
  const api = useApi();
  const name = normalizeUsername(typed);
  const asks = name !== own && isValidUsername(name);
  const term = useDebounced(name, delayMs);
  const { data, isError } = useQuery({
    queryKey: keys.usernameAvailable(term),
    queryFn: ({ signal }) =>
      api.get<{ available: boolean }>(`/me/username-available${qs({ username: term })}`, signal),
    enabled: asks && term === name,
  });
  if (name === own) return "same";
  if (!asks) return "invalid";
  if (term !== name || !(data || isError)) return "checking";
  return !data ? "unchecked" : data.available ? "available" : "taken";
}

export function useChangeUsername() {
  const api = useApi();
  return useWrite<{ username: string }>({
    write: (input) => api.patch("/me/username", input),
    optimistic: ({ username }) => [patchMe((p) => ({ ...p, username }))],
    invalidates: () => [keys.me, keys.profiles],
  });
}

/** Makes the key the reader gives an assistant. */
export function useStartConnection() {
  const api = useApi();
  return useWrite<{ app: W.ConnectionApp }, { key: string }>({
    write: (input) => api.post("/connections", input),
  });
}

export function useEndConnection() {
  const api = useApi();
  return useWrite<{ id: string }>({
    write: ({ id }) => api.delete(path`/connections/${id}`),
  });
}

export function useSetVisibility() {
  const api = useApi();
  return useWrite<Partial<W.MyProfile["visibility"]>>({
    write: (change) => api.patch("/me/visibility", change),
    optimistic: (change) => [
      patchMe((p) => ({ ...p, visibility: { ...p.visibility, ...change } })),
    ],
    invalidates: () => [keys.me, keys.profiles],
  });
}

export const NOTIFICATION_LABELS: Record<W.NotificationCategory, string> = {
  reads: "Your reads",
  club_replies: "Club replies",
  meetings: "Club meetings",
  announcements: "Foxing announcements",
  follows: "New followers",
  reactions: "Reactions",
  club_activity: "Club activity",
  club_admin: "Club admin",
  milestones: "Reading milestones",
  messages: "Messages",
};
export const NOTIFICATION_CATEGORIES = Object.keys(NOTIFICATION_LABELS) as W.NotificationCategory[];

/** A field left out keeps what is stored, and so does a category: send only what changed. */
export function useSetNotificationPrefs() {
  const api = useApi();
  return useWrite<Partial<W.ReadNotificationPrefs>>({
    write: (prefs) => api.patch("/me/notification-prefs", prefs),
    optimistic: (prefs) => [
      patchMe(({ notificationPrefs: stored, ...p }) => ({
        ...p,
        notificationPrefs: {
          ...stored,
          ...prefs,
          categories: { ...stored.categories, ...prefs.categories },
          emailCategories: { ...stored.emailCategories, ...prefs.emailCategories },
        },
      })),
    ],
    invalidates: () => [keys.me],
  });
}

/** Registers a phone's push token to the signed-in reader; registering it again only refreshes it. */
export function useRegisterPush() {
  const api = useApi();
  return useWrite<{ token: string; platform: "ios" | "android" }, { ok: true }>({
    write: (input) => api.post("/push/register", input),
  });
}

export function useCheckout() {
  const api = useApi();
  return useWrite<{ plan: "monthly" | "annual" }, { url: string }>({
    write: (input) => api.post("/billing/checkout", input),
  });
}

/** Stripe's billing pages. `card` opens the one step that saves a new card, and comes back to Settings, which offers to pay what is owed with it. */
export function useBillingPortal() {
  const api = useApi();
  return useWrite<{ card: boolean } | void, { url: string }>({
    write: (input) => api.post(`/billing/portal${qs({ card: input?.card && 1 })}`),
  });
}

/** What the reader's failed subscriptions owe, in cents, read from Stripe. */
export function useAmountDue(enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: keys.amountDue,
    queryFn: () => api.get<{ amountCents: number }>("/billing/due").then((r) => r.amountCents),
    enabled,
  });
}

/** Pays it with the new card. The total is the one the reader was shown. */
export function usePayDue() {
  const api = useApi();
  return useWrite<{ amountCents: number }, { paid: number; owed: number }>({
    write: (input) => api.post("/billing/pay-due", input),
  });
}

export function useAccountClubs() {
  const api = useApi();
  return useQuery({
    queryKey: keys.accountClubs,
    // Asked afresh each time: who can take a club over is chosen from this list.
    refetchOnMount: "always",
    queryFn: () => api.get<{ clubs: W.ClubHandover[] }>("/account/clubs").then((r) => r.clubs),
  });
}

/** successors maps each read the person leads to who takes it over, or null to cancel it
 *  with refunds. The caller signs out and leaves once this resolves. */
export function useDeleteAccount() {
  const api = useApi();
  return useWrite<{ successors: Record<string, string | null> }>({
    write: (input) => api.delete("/account", input),
  });
}
