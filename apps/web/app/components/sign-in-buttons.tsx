// The ways to sign in that take one press: a passkey, Google and Apple.
import type { signInMethods } from "@dustinedwards/site-runtime/sign-in";
import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { signInWithPasskey, signalPasskeys } from "@dustinedwards/site-runtime/sign-in-client";
import { useEffect, useState } from "react";
import { FormError } from "~/components/ui";
import { afterLink, afterLinkNew, authClient, signIn } from "~/lib/auth-client";
import "~/styles/account.css";

function GoogleGlyph() {
  return (
    <svg aria-hidden="true" viewBox="0 0 18 18" className="fx-auth-shell-icon">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615Z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z"
      />
      <path
        fill="#FBBC05"
        d="M3.964 10.706A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.706V4.962H.957A8.997 8.997 0 0 0 0 9c0 1.452.348 2.827.957 4.038l3.007-2.332Z"
      />
      <path
        fill="#EA4335"
        d="M9 3.582c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.962L3.964 7.294C4.672 5.167 6.656 3.582 9 3.582Z"
      />
    </svg>
  );
}

function AppleGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 814 1000"
      className="fx-auth-shell-icon"
      fill="currentColor"
    >
      <path d="M788 341c-6 4-108 62-108 190 0 148 130 200 134 202-1 3-21 72-69 142-43 62-88 124-156 124s-86-40-165-40c-77 0-104 41-166 41s-106-57-156-127C44 791 0 668 0 551 0 364 122 264 241 264c64 0 117 42 157 42 38 0 98-45 171-45 28 0 128 3 194 80zM564 166c30-36 51-85 51-135 0-7-1-14-2-19-48 2-106 32-140 73-27 31-53 80-53 131 0 8 1 15 2 18 3 1 9 1 14 1 43 0 98-29 128-69z" />
    </svg>
  );
}

/** After a passkey sign-in, tells the password manager which passkeys Foxing still accepts (Signal API). Best effort. */
async function signalAfterPasskeySignIn(userId: string | null) {
  try {
    const { data } = await authClient.passkey.listUserPasskeys();
    if (data)
      await signalPasskeys({ user: userId, credentialIds: data.map((p) => p.credentialID) });
  } catch {}
}

/** The main way in; also offers saved passkeys in the email field's suggestions (conditional mediation). */
export function PasskeyButton({ redirectTo = "/me" }: { redirectTo?: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function tryPasskey(autoFill: boolean) {
    const res = await signInWithPasskey(authClient, { autoFill });
    if (!res?.error) {
      await signalAfterPasskeySignIn(res.data?.user?.id ?? null);
      window.location.assign(redirectTo);
      return;
    }
    const code = (res.error as { code?: string }).code;
    if (autoFill || code === "AUTH_CANCELLED") return;
    setError(
      code === "RATE_LIMIT_UNAVAILABLE"
        ? "Sign-in is busy right now. Wait a minute and try again, or use the email link below."
        : code === "EMAIL_RATE_LIMITED" || code === "TOO_MANY_REQUESTS"
          ? "Too many tries. Wait a while, then try again, or use the email link below."
          : "That passkey didn't work. Try again, or use another way below.",
    );
  }

  useEffect(() => {
    if (typeof PublicKeyCredential === "undefined") return;
    void PublicKeyCredential.isConditionalMediationAvailable?.().then((ok) => {
      if (ok) void tryPasskey(true).catch(() => {});
    });
    // oxlint-disable-next-line react/exhaustive-deps -- once per page; the browser holds one pending autofill request
  }, []);

  const startPasskey = async () => {
    setPending(true);
    setError(null);
    await tryPasskey(false).catch(() =>
      setError("Could not sign in. Check your connection and try again."),
    );
    setPending(false);
  };

  return (
    <div className="cap-stack" data-gap="4">
      <button
        type="button"
        disabled={pending}
        className="cap-btn cap-full"
        data-variant="primary"
        data-size="lg"
        onClick={() => void startPasskey()}
      >
        Sign in with a passkey
      </button>
      <FormError error={error} />
    </div>
  );
}

const SOCIAL = [
  { provider: "google", name: "Google", Glyph: GoogleGlyph },
  { provider: "apple", name: "Apple", Glyph: AppleGlyph },
] as const;

/** An OAuth redirect. Both a new reader and a returning one pass through /passkey, then go to /onboarding or `next`; a failure returns to /login with Better Auth's ?error=. */
export function SocialButtons({
  methods,
  next = "/me",
}: {
  methods: ReturnType<typeof signInMethods>;
  next?: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(provider: "google" | "apple") {
    setPending(true);
    setError(null);
    const res = await signIn
      .social({
        provider,
        callbackURL: afterLink(next),
        newUserCallbackURL: afterLinkNew(next),
        errorCallbackURL: SIGN_IN_PATH,
      })
      .catch(() => null);
    setPending(false);
    if (!res || res.error) setError("That sign-in did not start. Try again or use another way.");
  }

  return (
    <>
      {SOCIAL.filter(({ provider }) => methods[provider]).map(({ provider, name, Glyph }) => (
        <button
          key={provider}
          type="button"
          disabled={pending}
          className="cap-btn cap-full"
          data-size="lg"
          onClick={() => void start(provider)}
        >
          <Glyph />
          Continue with {name}
        </button>
      ))}
      <FormError error={error} />
    </>
  );
}
