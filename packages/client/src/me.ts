// Every write refetches "me" and the reader's public profile.
import type * as W from "@foxing/types";
import { useQuery } from "@tanstack/react-query";
import { useDebounced } from "capsomer/react/form-hooks";
import { qs } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { patch, useSeededQuery } from "capsomer/react/data";
import { useWrite } from "./query";

export function useMe<S extends W.Me | undefined = undefined>(seed?: S, enabled = true) {
  const api = useApi();
  return useSeededQuery({ queryKey: keys.me, queryFn: () => api.get<W.Me>("/me"), enabled }, seed);
}

function patchMe(update: (p: W.MyProfile) => W.MyProfile) {
  return patch<W.Me>(keys.me, (me) => (me.profile ? { ...me, profile: update(me.profile) } : me));
}

export interface ProfileFields {
  displayName?: string | null;
  bio?: string | null;
  favoriteGenres?: string[];
  avatarUrl?: string | null;
  backdropUrl?: string | null;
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

export function useUsernameAvailable(name: string, enabled: boolean, delayMs = 400) {
  const api = useApi();
  const term = useDebounced(name, delayMs);
  const settled = enabled && term === name;
  const { data } = useQuery({
    queryKey: keys.usernameAvailable(term),
    queryFn: ({ signal }) =>
      api.get<{ available: boolean }>(`/me/username-available${qs({ username: term })}`, signal),
    enabled: settled,
  });
  return settled && data ? data.available : null;
}

export function useChangeUsername() {
  const api = useApi();
  return useWrite<{ username: string }>({
    write: (input) => api.patch("/me/username", input),
    optimistic: ({ username }) => [patchMe((p) => ({ ...p, username }))],
    invalidates: () => [keys.me, keys.profiles],
  });
}

export function useSetVisibility() {
  const api = useApi();
  return useWrite<Required<W.MyProfile["visibility"]>>({
    write: (prefs) => api.patch("/me/visibility", prefs),
    optimistic: (visibility) => [patchMe((p) => ({ ...p, visibility }))],
    invalidates: () => [keys.me, keys.profiles],
  });
}

export const NOTIFICATION_LABELS: Record<W.NotificationCategory, { label: string }> = {
  reads: { label: "Your reads" },
  club_replies: { label: "Club replies" },
  meetings: { label: "Club meetings" },
  announcements: { label: "Foxing announcements" },
  follows: { label: "New followers" },
  reactions: { label: "Reactions" },
  club_activity: { label: "Club activity" },
  club_admin: { label: "Club admin" },
  milestones: { label: "Reading milestones" },
  messages: { label: "Messages" },
};
export const NOTIFICATION_CATEGORIES = Object.keys(NOTIFICATION_LABELS) as W.NotificationCategory[];

/** A field left out keeps what is stored. */
export function useSetNotificationPrefs() {
  const api = useApi();
  return useWrite<Partial<W.ReadNotificationPrefs>>({
    write: (prefs) => api.patch("/me/notification-prefs", prefs),
    optimistic: (prefs) => [
      patchMe((p) => ({ ...p, notificationPrefs: { ...p.notificationPrefs, ...prefs } })),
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

/** Stripe's billing pages. `card` opens the one step that saves a new card, and comes back to Settings to pay what is owed with it. */
export function useBillingPortal() {
  const api = useApi();
  return useWrite<{ card: boolean } | void, { url: string }>({
    write: (input) => api.post(`/billing/portal${input?.card ? "?card=1" : ""}`),
  });
}

/** Back from saving a new card: pays what the reader's failed subscriptions owe with it. */
export function usePayDue() {
  const api = useApi();
  return useWrite<void, { paid: number; owed: number }>({
    write: () => api.post("/billing/pay-due"),
  });
}

export function useAccountClubs() {
  const api = useApi();
  return useQuery({
    queryKey: keys.accountClubs,
    queryFn: () => api.get<{ clubs: W.ClubHandover[] }>("/account/clubs").then((r) => r.clubs),
  });
}

/** What deleting the account does to each read the person leads. */
export function useAccountReads() {
  const api = useApi();
  return useQuery({
    queryKey: keys.accountReads,
    queryFn: () => api.get<{ reads: W.AccountRead[] }>("/account/reads").then((r) => r.reads),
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
