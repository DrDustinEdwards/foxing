import {
  signInAgainIfStale as signInAgain,
  signInClientPlugins,
} from "@dustinedwards/site-runtime/sign-in-client";
import { createAuthClient } from "better-auth/react";
import { signInHref } from "@dustinedwards/site-runtime/sign-in-path";

export const authClient = createAuthClient({
  plugins: signInClientPlugins(),
});

export const { signIn } = authClient;

/** After a sign-in: offer a passkey (skipped when one exists or after a recent "Not now"), then `next`. */
export const afterLink = (next: string) => `/passkey?next=${encodeURIComponent(next)}`;
export const afterLinkNew = (next: string) =>
  afterLink(`/onboarding?${new URLSearchParams({ next })}`);

export const signInAgainIfStale = (error: unknown) => signInAgain(error, signInHref);

/** Throws when the server did not sign the reader out, so nobody is sent home as if it had. */
export async function signOutToHome(): Promise<void> {
  const { error } = await authClient.signOut();
  if (error) throw new Error("Sign-out failed", { cause: error });
  window.location.assign("/");
}
