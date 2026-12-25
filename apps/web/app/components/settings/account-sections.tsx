import {
  normalizeUsername,
  useChangeUsername,
  useUpdateMe,
  useUsernameStatus,
  USERNAME_HINT,
} from "@foxing/client";
import { PROFILE_MAX } from "@foxing/types";
import { useId, useState } from "react";
import { Card, inputClass, SubmitRow } from "./settings-card";
import { authClient } from "~/lib/auth-client";
import { signalCurrentUserDetails } from "@dustinedwards/site-runtime/sign-in-client";
import { ButtonLink } from "capsomer/react/link";
import { signInHref } from "@dustinedwards/site-runtime/sign-in-path";
import "~/styles/account.css";

export function ProfileSection({
  initial,
}: {
  initial: {
    userId: string;
    email: string;
    displayName: string;
    bio: string;
    favoriteGenres: string;
  };
}) {
  const [displayName, setDisplayName] = useState(initial.displayName);
  const [bio, setBio] = useState(initial.bio);
  const [genres, setGenres] = useState(initial.favoriteGenres);
  const [status, setStatus] = useState<"saved" | null>(null);
  const { run, pending, error } = useUpdateMe();

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setStatus(null);
    const saved = await run({
      displayName: displayName.trim() || null,
      bio: bio.trim() || null,
      favoriteGenres: genres
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean),
    });
    if (!saved) return;
    setStatus("saved");
    void signalCurrentUserDetails({
      user: initial.userId,
      name: initial.email,
      displayName: displayName.trim() || undefined,
    });
  }

  return (
    <Card title="Profile">
      <form onSubmit={(e) => void save(e)} className="cap-stack">
        <label className="cap-field">
          <span className="fx-label">Display name</span>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={80}
            className={inputClass}
          />
        </label>
        <div className="cap-stack" data-gap="2">
          <span className="fx-between fx-ui-muted">
            <label htmlFor="profile-bio">Bio</label>
            <span
              id="profile-bio-count"
              className="cap-text"
              data-size="tiny"
              data-face="mono"
              data-tone="dim"
            >
              {bio.length} / {PROFILE_MAX.bio}
            </span>
          </span>
          <textarea
            id="profile-bio"
            aria-describedby="profile-bio-count"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            maxLength={PROFILE_MAX.bio}
            rows={3}
            className={inputClass}
          />
        </div>
        <label className="cap-field">
          <span className="fx-label">
            Favorite genres, up to {PROFILE_MAX.genres}, separated by commas
          </span>
          <input
            value={genres}
            onChange={(e) => setGenres(e.target.value)}
            className={inputClass}
          />
        </label>
        <SubmitRow
          disabled={pending}
          pending={pending}
          label="Save profile"
          pendingLabel="Saving..."
          done={status === "saved" ? "Saved." : null}
          error={error}
        />
      </form>
    </Card>
  );
}

export function UsernameSection({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [status, setStatus] = useState<"saved" | null>(null);
  const { run, pending, error } = useChangeUsername();
  const inputId = useId();
  const normalized = normalizeUsername(value);
  const avail = useUsernameStatus(value, saved);
  const free = avail === "available" || avail === "unchecked";

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setStatus(null);
    if (await run({ username: normalized })) {
      setSaved(normalized);
      setStatus("saved");
    }
  }

  return (
    <Card title="Username">
      <form onSubmit={(e) => void save(e)} className="cap-stack" data-gap="4">
        <div className="cap-field">
          <label className="block fx-label" htmlFor={inputId}>
            Username
          </label>
          <span className="cap-stack" data-gap="2">
            <span className="cap-cluster" data-gap="3">
              <span className="fx-ui-dim">@</span>
              <input
                id={inputId}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                aria-describedby={`${inputId}-status`}
                className={inputClass}
              />
            </span>
            <span id={`${inputId}-status`} className="fx-ui-small" aria-live="polite">
              {avail === "checking" ? (
                <span className="cap-text" data-tone="dim">
                  Checking...
                </span>
              ) : null}
              {avail === "available" ? (
                <span className="fx-account-sections-label-4">Available.</span>
              ) : null}
              {avail === "taken" ? (
                <span className="cap-text" data-size="small" data-tone="crit" data-face="ui">
                  That username is taken.
                </span>
              ) : null}
              {avail === "invalid" ? (
                <span className="cap-text" data-size="small" data-tone="crit" data-face="ui">
                  {USERNAME_HINT}
                </span>
              ) : null}
            </span>
          </span>
        </div>
        <SubmitRow
          disabled={!free || pending}
          pending={pending}
          label="Change username"
          pendingLabel="Saving..."
          done={status === "saved" ? "Saved." : null}
          error={error}
        />
      </form>
    </Card>
  );
}

export function EmailSection({ initial }: { initial: string }) {
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<"sent" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function change(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setStatus(null);
    setError(null);
    const newEmail = email.trim();
    try {
      const res = await authClient.changeEmail({ newEmail });
      if (res.error) {
        setError("Could not change your email. Check the address and try again.");
        return;
      }
      setStatus("sent");
      setEmail("");
    } catch {
      setError("Could not change your email. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card title="Email">
      <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
        <span className="cap-text" data-tone="ink" data-weight="strong">
          {initial}
        </span>
        . We email this address first. After you approve there, the new address gets a link to
        confirm.
      </p>
      <form onSubmit={(e) => void change(e)} className="cap-stack" data-gap="4">
        <label className="cap-field">
          <span className="fx-label">New email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            className={inputClass}
          />
        </label>
        <SubmitRow
          disabled={pending || email.trim().length === 0}
          pending={pending}
          label="Change email"
          pendingLabel="Sending..."
          done={status === "sent" ? `Sent. Open the link we emailed to ${initial} first.` : null}
          error={error}
        />
      </form>
    </Card>
  );
}

export function AdminSection() {
  return (
    <Card title="Admin">
      <ButtonLink to="/admin">Open admin dashboard</ButtonLink>
    </Card>
  );
}

export function DataSection({ fresh }: { fresh: boolean }) {
  return (
    <Card title="Your data">
      <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
        The download holds your account, your notes, and your reading history, but not the files of
        books you uploaded.
      </p>
      {fresh ? null : (
        <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
          Sign in again first.
        </p>
      )}
      {fresh ? (
        <ButtonLink href="/api/v1/account/export">Download your data</ButtonLink>
      ) : (
        <ButtonLink to={signInHref("/settings")}>Sign in again</ButtonLink>
      )}
      <ButtonLink to="/import">Import from Goodreads or StoryGraph</ButtonLink>
    </Card>
  );
}
