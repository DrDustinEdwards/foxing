import {
  CONFIRM_PATH,
  SIGN_IN_EXPIRES_IN_WORDS,
  SIGN_IN_PATH,
} from "@dustinedwards/site-runtime/sign-in";
import { SIGN_IN_WORDS, UNDELIVERABLE_EMAIL } from "@dustinedwards/site-runtime/sign-in-words";
import { mountTurnstile } from "@dustinedwards/site-runtime/turnstile";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, InputHTMLAttributes, ReactNode } from "react";
import { Link } from "capsomer/react/link";
import { authClient, signIn } from "~/lib/auth-client";
import { signInWithPasskey, signalPasskeys } from "@dustinedwards/site-runtime/sign-in-client";
import { useHydrated } from "capsomer/react/hooks";

export type SignInMethods = { google: boolean; apple: boolean; turnstileSiteKey: string | null };

/** After a sign-in: offer a passkey (skipped when one exists or after a recent "Not now"), then `next`. */
const afterLink = (next: string) => `/passkey?next=${encodeURIComponent(next)}`;
/** A new reader sets up their profile first, then goes on. */
const afterLinkNew = (next: string) => afterLink(`/onboarding?${new URLSearchParams({ next })}`);

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
  terms,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** On the pages where an account can begin: the line that says continuing accepts the terms. */
  terms?: boolean;
}) {
  return (
    <main className="fx-auth-shell-grid">
      <div className="cap-stack fx-auth-shell-box" data-gap="7">
        <Link to="/" className="justify-center fx-auth-shell-link">
          <span aria-hidden="true">🦊</span>
          <span>Foxing</span>
        </Link>
        <div className="cap-stack" data-gap="5">
          <div className="cap-card cap-stack fx-auth-shell-card" data-gap="7">
            <div className="cap-stack" data-gap="4">
              <h1 className="cap-title" data-size="3">
                {title}
              </h1>
              {subtitle ? <p className="fx-auth-shell-text">{subtitle}</p> : null}
            </div>
            <div>{children}</div>
            {terms ? (
              <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                By continuing you agree to the <AuthLink to="/terms">Terms</AuthLink> and{" "}
                <AuthLink to="/privacy">Privacy Policy</AuthLink>.
              </p>
            ) : null}
          </div>
          {footer ? (
            <div className="cap-text fx-auth-shell-box-2" data-align="center">
              {footer}
            </div>
          ) : null}
        </div>
      </div>
    </main>
  );
}

/** A confirm button posting to the page's own URL, token included, so the browser follows Better Auth's redirect. */
export function ConfirmButtonForm({ label, limited }: { label: string; limited?: boolean }) {
  return (
    <form method="post" className="cap-stack" data-gap="4">
      {limited ? (
        <p role="alert" className="cap-text" data-size="small" data-tone="crit" data-face="ui">
          Too many tries. Wait a minute, then try again.
        </p>
      ) : null}
      <button type="submit" className="cap-btn cap-full" data-variant="primary" data-size="lg">
        {label}
      </button>
    </form>
  );
}

function Field({ label, ...props }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="cap-field">
      <span className="fx-auth-shell-label">{label}</span>
      <input className="cap-input fx-input-ground cap-full" {...props} />
    </label>
  );
}

export function AuthLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="fx-auth-shell-link-2">
      {children}
    </Link>
  );
}

const authSecondaryButtonClass = "cap-btn cap-full";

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

async function startSocial(
  provider: "google" | "apple",
  redirectTo: string,
  setPending: (pending: boolean) => void,
) {
  setPending(true);
  try {
    await signIn.social({
      provider,
      callbackURL: afterLink(redirectTo),
      newUserCallbackURL: afterLinkNew(redirectTo),
      errorCallbackURL: SIGN_IN_PATH,
    });
  } finally {
    setPending(false);
  }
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

/** An OAuth redirect: a new user (no profile row) lands on /onboarding, an existing one on /me; a failure returns to /login with Better Auth's ?error=. */
function SocialButton({
  provider,
  redirectTo = "/me",
}: {
  provider: "google" | "apple";
  redirectTo?: string;
}) {
  const [pending, setPending] = useState(false);
  const Glyph = provider === "google" ? GoogleGlyph : AppleGlyph;
  return (
    <button
      type="button"
      disabled={pending}
      className={authSecondaryButtonClass}
      data-size="lg"
      onClick={() => void startSocial(provider, redirectTo, setPending)}
    >
      <Glyph />
      {provider === "google" ? "Continue with Google" : "Continue with Apple"}
    </button>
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
      if (ok) void tryPasskey(true);
    });
    // oxlint-disable-next-line react/exhaustive-deps -- once per page; the browser holds one pending autofill request
  }, []);

  const startPasskey = async () => {
    setPending(true);
    setError(null);
    await tryPasskey(false);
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
      {error ? (
        <p role="alert" className="cap-text" data-size="small" data-tone="crit" data-face="ui">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function SocialButtons({ methods, next }: { methods: SignInMethods; next?: string }) {
  return (
    <>
      {methods.google ? <SocialButton provider="google" redirectTo={next} /> : null}
      {methods.apple ? <SocialButton provider="apple" redirectTo={next} /> : null}
    </>
  );
}

export function signInErrorMessage(code: string | null): string | null {
  if (!code) return null;
  // Accounts are joined only by a signed-in person (site-runtime ./sign-in), never by a
  // matching email at sign-in, so this is the one error with a way forward to explain.
  if (code === "account_not_linked") {
    return "That email already has a Foxing account. Sign in with an email link, then connect Google or Apple in Settings.";
  }
  return "That sign-in did not complete. Try again or use another way.";
}

export function AuthDivider() {
  return (
    <div className="cap-cluster" data-gap="4" aria-hidden="true">
      <span className="fx-auth-shell-label-2" />
      <span className="fx-auth-shell-label-3">or</span>
      <span className="fx-auth-shell-label-2" />
    </div>
  );
}

/** "Email me a sign-in link": enumeration-safe (the same check-your-email state shows for any address); with Turnstile on, its token goes as x-captcha-response. */
export function MagicLinkForm({
  turnstileSiteKey,
  next = "/me",
}: {
  turnstileSiteKey: string | null;
  next?: string;
}) {
  const [pending, setPending] = useState(false);
  const hydrated = useHydrated();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const widget = useRef<HTMLDivElement>(null);

  // A token is good for one request, so each attempt gets a fresh widget.
  useEffect(() => {
    if (!turnstileSiteKey || !widget.current) return;
    return mountTurnstile(widget.current, turnstileSiteKey);
  }, [turnstileSiteKey, attempt]);

  if (sentTo)
    return <SignInCodeForm email={sentTo} next={next} onRestart={() => setSentTo(null)} />;

  const sendLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setRefusal(null);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const token = String(form.get("cf-turnstile-response") ?? "");
    const res = await signIn
      .magicLink(
        {
          email,
          callbackURL: afterLink(next),
          newUserCallbackURL: afterLinkNew(next),
          errorCallbackURL: CONFIRM_PATH,
        },
        turnstileSiteKey ? { headers: { "x-captcha-response": token } } : undefined,
      )
      .catch(() => null);
    setPending(false);
    if (res === null) {
      setRefusal("Could not send the link. Check your connection and try again.");
      return;
    }
    // Only refusals about the site are shown (bot check, undeliverable address, link requests off); anything else gets the
    // same neutral result, so the form never says whether an address has an account.
    const code = (res?.error as { code?: string } | undefined)?.code;
    if (code === "MISSING_RESPONSE" || code === "VERIFICATION_FAILED") {
      setRefusal("Complete the check, then send the link again.");
      setAttempt((n) => n + 1);
      return;
    }
    // Email Service will not mail the address, so check-your-inbox would wait for nothing (422 UNDELIVERABLE_EMAIL).
    if (code === UNDELIVERABLE_EMAIL) {
      setRefusal(SIGN_IN_WORDS.link.undeliverable);
      return;
    }
    if (code === "TURNSTILE_NOT_SET" || code === "RATE_LIMIT_UNAVAILABLE") {
      setRefusal(
        "Sign-in by email is not available right now. Use a passkey, Google or Apple, or try again later.",
      );
      return;
    }
    setSentTo(email);
  };

  return (
    <form className="cap-stack" data-gap="4" onSubmit={(event) => void sendLink(event)}>
      <Field
        label="Email"
        name="email"
        type="email"
        required
        autoComplete="username webauthn"
        spellCheck={false}
        enterKeyHint="send"
      />
      {turnstileSiteKey ? <div ref={widget} /> : null}
      {refusal ? (
        <p role="alert" className="cap-text" data-size="small" data-tone="crit" data-face="ui">
          {refusal}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending || !hydrated}
        className={authSecondaryButtonClass}
        data-size="lg"
      >
        {pending ? "Sending..." : "Email me a sign-in link"}
      </button>
    </form>
  );
}

/**
 * What a refused code means, from Better Auth's email OTP error codes and site-runtime's per-address limit.
 * INVALID_OTP is both a wrong code and a gone one; after three wrong tries the code is spent, which Better Auth says only on the fourth.
 */
function signInCodeError(code: string | undefined, wrongTries: number): string {
  if (code === "TOO_MANY_ATTEMPTS" || (code === "INVALID_OTP" && wrongTries >= 3))
    return "That code had three wrong tries, so it no longer works. Open the link in the same email, or send yourself a new one.";
  if (code === "INVALID_OTP")
    return "That code is not right. Check the six digits in the newest email from Foxing: a code from an older email, or one already used, does not work.";
  if (code === "OTP_EXPIRED")
    return `That code has expired: codes work for ${SIGN_IN_EXPIRES_IN_WORDS}. Send yourself a new one.`;
  if (code === "RATE_LIMIT_UNAVAILABLE")
    return "Codes cannot be checked right now. Open the link in the email, or try again in a minute.";
  if (code === "EMAIL_RATE_LIMITED" || code === "TOO_MANY_REQUESTS")
    return "Too many wrong codes for this address. Use the link in the email, or try again in an hour.";
  return "The code could not be checked. Check your connection and try again.";
}

/** The same mail carries a six-digit code for when the link opens in another browser; three wrong codes spend it. `onRestart` returns to the email form. */
function SignInCodeForm({
  email,
  next,
  onRestart,
}: {
  email: string;
  next: string;
  onRestart: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [wrongTries, setWrongTries] = useState(0);
  const submitCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setFailure(null);
    const otp = String(new FormData(event.currentTarget).get("code") ?? "").trim();
    const res = await signIn.emailOtp({ email, otp }).catch(() => null);
    if (res && !res.error) {
      window.location.assign(afterLink(next));
      return;
    }
    const code = (res?.error as { code?: string } | undefined)?.code;
    const tries = code === "INVALID_OTP" ? wrongTries + 1 : wrongTries;
    setWrongTries(tries);
    setPending(false);
    setFailure(signInCodeError(code, tries));
  };

  return (
    <form className="cap-stack" data-gap="4" onSubmit={(event) => void submitCode(event)}>
      <p role="status" className="fx-auth-shell-text-2">
        Check your email for a link or code. Valid for {SIGN_IN_EXPIRES_IN_WORDS}.
      </p>
      <Field
        label="Code"
        name="code"
        required
        inputMode="numeric"
        autoComplete="one-time-code"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        pattern="[0-9]{6}"
        maxLength={6}
      />
      {failure ? (
        <p role="alert" className="cap-text" data-size="small" data-tone="crit" data-face="ui">
          {failure}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={authSecondaryButtonClass} data-size="lg">
        {pending ? "Signing in..." : "Sign in with the code"}
      </button>
      <button type="button" onClick={onRestart} className="cap-btn cap-full" data-variant="ghost">
        Send a new link and code
      </button>
    </form>
  );
}
