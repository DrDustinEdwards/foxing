import {
  signInAgainIfStale as signInAgain,
  signInClientPlugins,
} from "@dustinedwards/site-runtime/sign-in-client";
import { createAuthClient } from "better-auth/react";
import { signInHref } from "@dustinedwards/site-runtime/sign-in-path";
import { withVia } from "./signup-source";

export const authClient = createAuthClient({
  plugins: signInClientPlugins(),
});

export const { signIn } = authClient;

/** After a sign-in: offer a passkey (skipped when one exists or after a recent "Not now"), then `next`. */
export const afterLink = (next: string) => `/passkey?next=${encodeURIComponent(next)}`;
export const afterLinkNew = (next: string, via: string | null = null) =>
  withVia(afterLink(`/onboarding?${new URLSearchParams({ next })}`), via);

export const signInAgainIfStale = (error: unknown) => signInAgain(error, signInHref);

/** Throws when the server did not sign the reader out, so nobody is sent home as if it had. */
export async function signOutToHome(): Promise<void> {
  const { error } = await authClient.signOut();
  if (error) throw new Error("Sign-out failed", { cause: error });
  // The recent searches (RECENT_KEY in search-commands, not imported: it would add the palette to every sign-in page).
  try {
    localStorage.removeItem("foxing:recent-searches");
  } catch {
    // Storage is blocked, so nothing was kept.
  }
  window.location.assign("/");
}
