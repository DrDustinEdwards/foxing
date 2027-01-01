// Signing in by email: the form that asks for a link, and the box for the code the same mail carries.
import { CONFIRM_PATH, SIGN_IN_EXPIRES_IN_WORDS } from "@dustinedwards/site-runtime/sign-in";
import { SIGN_IN_WORDS, UNDELIVERABLE_EMAIL } from "@dustinedwards/site-runtime/sign-in-words";
import { mountTurnstile } from "@dustinedwards/site-runtime/turnstile";
import { useHydrated } from "capsomer/react/hooks";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, InputHTMLAttributes } from "react";
import { Swap } from "~/components/swap";
import { FormError } from "~/components/ui";
import { afterLink, afterLinkNew, signIn } from "~/lib/auth-client";
import "~/styles/account.css";

function Field({ label, ...props }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="cap-field">
      <span className="fx-field-label">{label}</span>
      <input className="cap-input fx-input-ground cap-full" {...props} />
    </label>
  );
}

/**
 * Why no link was sent, or null when one was. Only what is true of any address is said (the bot check, an address Email Service
 * will not mail, a limit, a fault); any other refusal reads as sent, so the form never says whether an address has an account.
 */
function linkRefusal(res: { error?: unknown } | null): string | null {
  if (!res) return "Could not send the link. Check your connection and try again.";
  const { code, status = 0 } = (res.error ?? {}) as { code?: string; status?: number };
  if (code === "MISSING_RESPONSE" || code === "VERIFICATION_FAILED")
    return "Complete the check, then send the link again.";
  if (code === UNDELIVERABLE_EMAIL) return SIGN_IN_WORDS.link.undeliverable;
  if (status === 429) return "Too many tries. Wait a while, then try again.";
  if (status >= 500)
    return "Sign-in by email is not available right now. Use another way on this page, or try again later.";
  return null;
}

/** "Email me a sign-in link": enumeration-safe (the same check-your-email state shows for any address); with Turnstile on, its token goes as x-captcha-response. */
export function MagicLinkForm({
  turnstileSiteKey,
  next = "/me",
  via,
  label = "Email me a sign-in link",
}: {
  turnstileSiteKey: string | null;
  next?: string;
  /** What the button says: a new reader is not signing in yet. */
  label?: string;
  /** The listing that sent this browser (lib/signup-source.ts). */
  via: string | null;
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
          newUserCallbackURL: afterLinkNew(next, via),
          errorCallbackURL: CONFIRM_PATH,
        },
        turnstileSiteKey ? { headers: { "x-captcha-response": token } } : undefined,
      )
      .catch(() => null);
    setPending(false);
    const refused = linkRefusal(res);
    setRefusal(refused);
    if (refused) setAttempt((n) => n + 1);
    else setSentTo(email);
  };

  // Each form takes the other's place, and the focus its button had: the Code field, then the Email field again.
  return (
    <Swap step={sentTo}>
      {sentTo ? (
        <SignInCodeForm
          email={sentTo}
          next={next}
          // The form comes back with an empty check box, which only a new attempt fills.
          onRestart={() => {
            setSentTo(null);
            setAttempt((n) => n + 1);
          }}
        />
      ) : (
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
          <FormError error={refusal} />
          <button
            type="submit"
            disabled={pending || !hydrated}
            className="cap-btn cap-full"
            data-size="lg"
          >
            {pending ? "Sending..." : label}
          </button>
        </form>
      )}
    </Swap>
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
      {/* Read out as the Code field takes the focus: it is that field's description. */}
      <p id="sign-in-code-sent" className="fx-ui-muted fx-auth-shell-text-2">
        Check your email for a link and a code. Valid for {SIGN_IN_EXPIRES_IN_WORDS}.
      </p>
      <Field
        label="Code"
        name="code"
        aria-describedby="sign-in-code-sent"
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
      <FormError error={failure} />
      <button type="submit" disabled={pending} className="cap-btn cap-full" data-size="lg">
        {pending ? "Signing in..." : "Sign in with the code"}
      </button>
      <button
        type="button"
        onClick={onRestart}
        disabled={pending}
        className="cap-btn cap-full"
        data-variant="ghost"
      >
        Use a different email or send again
      </button>
    </form>
  );
}
