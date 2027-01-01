import type { ReactNode } from "react";
import { Link } from "capsomer/react/link";
import { FormError } from "~/components/ui";
import { Wordmark } from "~/components/wordmark";
import "~/styles/account.css";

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
        <Link to="/" className="fx-auth-shell-mark" aria-label="Foxing">
          <Wordmark />
        </Link>
        <div className="cap-stack" data-gap="5">
          <div className="cap-card cap-stack fx-auth-shell-card" data-gap="7">
            <div className="cap-stack" data-gap="4">
              <h1 className="cap-title" data-size="3">
                {title}
              </h1>
              {subtitle ? <p className="fx-ui-muted">{subtitle}</p> : null}
            </div>
            <div>{children}</div>
            {terms ? (
              <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                By continuing you agree to the{" "}
                <span className="fx-auth-shell-terms">
                  <AuthLink to="/terms">Terms</AuthLink> and{" "}
                  <AuthLink to="/privacy">Privacy Policy</AuthLink>.
                </span>
              </p>
            ) : null}
          </div>
          {footer ? (
            <div className="cap-text fx-ui-dim" data-align="center">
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
      <FormError error={limited ? "Too many tries. Wait a minute, then try again." : null} />
      <button type="submit" className="cap-btn cap-full" data-variant="primary" data-size="lg">
        {label}
      </button>
    </form>
  );
}

export function AuthLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="fx-auth-shell-link-2">
      {children}
    </Link>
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
      <span className="fx-small-dim">or</span>
      <span className="fx-auth-shell-label-2" />
    </div>
  );
}

/** What signing in is for, from the page the reader was on her way to: "to bring your list". */
const REASONS: [string, string][] = [
  ["/import", "to bring your list"],
  ["/library", "to add your ebook"],
  ["/join/", "to join"],
  ["/clubs/new", "to start a club"],
  ["/reads/new", "to start a read"],
];
export const signInReason = (next: string | null | undefined) =>
  REASONS.find(([path]) => next?.startsWith(path))?.[1];
