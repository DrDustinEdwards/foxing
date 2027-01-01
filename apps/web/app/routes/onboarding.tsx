import { USERNAME_HINT, useOnboard, useSetBookStatus, useUsernameStatus } from "@foxing/client";
import { useState } from "react";
import { redirect, useNavigate } from "react-router";
import { Link } from "capsomer/react/link";
import { profilesRepo, views } from "@foxing/core";
import { CoverImage } from "~/components/cover-image";
import { loaderBase } from "~/lib/loader.server";
import { sessionLookup } from "@dustinedwards/site-runtime/sign-in";
import { getAuth } from "~/lib/auth.server";
import type { Route } from "./+types/onboarding";
import { nextFrom, signInFrom } from "~/lib/sign-in-path";
import { noindexPageMeta } from "~/lib/seo";
import { useHydrated } from "capsomer/react/hooks";
import "~/styles/account.css";

export function meta() {
  return noindexPageMeta("Welcome to Foxing");
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env, db } = loaderBase(context, request);
  const session = await (await getAuth(env)).api.getSession(sessionLookup(request));
  if (!session?.user) throw redirect(signInFrom(request));
  const existing = await profilesRepo.getProfileById(db, session.user.id);
  // Where the reader was going when they turned out to be new: an invitation, a gift. /me is only the sign-in's own default.
  const asked = nextFrom(request);
  if (existing) throw redirect(asked ?? "/me");
  return {
    suggested: session.user.name ?? "",
    next: asked === "/me" ? null : asked,
    ...(await views.onboarding(db)),
  };
}

/** `step` is left out for a reader on their way somewhere, who has only the profile to set up. */
function Frame({ step, children }: { step?: 1 | 2; children: React.ReactNode }) {
  return (
    <div className="fx-onboarding-box">
      <div className="cap-stack fx-onboarding-stack" data-gap="7">
        <Link to="/" className="fx-onboarding-link">
          <span>Foxing</span>
        </Link>
        <div className="cap-stack" data-gap="4">
          {step ? <p className="group-label">Step {step} of 2</p> : null}
          <main className="cap-stack" data-gap="7">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

export default function Onboarding({ loaderData }: Route.ComponentProps) {
  const { suggested, starters, genres, next } = loaderData;
  const navigate = useNavigate();
  const [step, setStep] = useState<1 | 2>(1);
  const [chosen, setChosen] = useState<string[]>([]);
  const [username, setUsername] = useState("");
  // The one username rule and its check for a taken name, as Settings has them.
  const avail = useUsernameStatus(username);
  const onboard = useOnboard();
  const hydrated = useHydrated();
  const setStatus = useSetBookStatus();
  const [savingId, setSavingId] = useState<string | null>(null);
  const error = onboard.error ?? setStatus.error;
  const pending = onboard.pending;

  function toggleGenre(subject: string) {
    setChosen((prev) =>
      prev.includes(subject) ? prev.filter((s) => s !== subject) : [...prev, subject],
    );
  }

  async function onSubmitProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const displayName = String(form.get("displayName") ?? "").trim();
    const done = await onboard.run({
      username,
      displayName: displayName || undefined,
      favoriteGenres: chosen.length ? chosen : undefined,
    });
    if (!done) return;
    if (next) void navigate(next);
    else setStep(2);
  }

  async function startReading(book: (typeof starters)[number]) {
    setSavingId(book.id);
    const done = await setStatus.run({ bookId: book.id, status: "reading", book });
    setSavingId(null);
    // A book Foxing holds opens in the reader; any other goes to its page.
    if (done) void navigate(book.readable ? `/read/${book.slug}` : `/books/${book.slug}`);
  }

  if (step === 1) {
    return (
      <Frame step={next ? undefined : 1}>
        <h1 className="fx-onboarding-title">Set up your profile</h1>
        <form onSubmit={(e) => void onSubmitProfile(e)} className="cap-stack" data-gap="6">
          <label className="cap-field">
            <span className="fx-field-label">Username</span>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              maxLength={30}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="username"
              className="cap-input fx-full"
            />
            <span className="fx-small-dim" aria-live="polite">
              {avail === "taken" ? "That username is taken." : USERNAME_HINT}
            </span>
          </label>

          <label className="cap-field">
            <span className="fx-field-label">
              Display name <span className="fx-onboarding-label-3">(optional)</span>
            </span>
            <input
              name="displayName"
              defaultValue={suggested}
              maxLength={80}
              autoComplete="name"
              className="cap-input fx-full"
            />
          </label>

          {genres.length ? (
            <fieldset>
              <legend className="fx-field-label fx-onboarding-legend">
                Favorite genres <span className="fx-onboarding-label-3">(optional)</span>
              </legend>
              <div className="cap-cluster" data-gap="3">
                {genres.map((g) => {
                  const on = chosen.includes(g.subject);
                  return (
                    <button
                      key={g.subject}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleGenre(g.subject)}
                      className="cap-chip"
                    >
                      {g.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : null}

          {error ? (
            <p role="alert" className="cap-text" data-size="small" data-tone="crit" data-face="ui">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={pending || !hydrated || avail === "taken" || avail === "invalid"}
            className="cap-btn justify-center fx-onboarding-btn"
            data-variant="primary"
          >
            {pending ? "Saving..." : "Continue"}
          </button>
        </form>
      </Frame>
    );
  }

  return (
    <Frame step={2}>
      <div className="cap-stack">
        <h1 className="fx-onboarding-title">Start your first book</h1>
        {error ? (
          <p role="alert" className="fx-onboarding-text-2">
            {error}
          </p>
        ) : null}
      </div>

      {starters.length ? (
        <ul className="fx-onboarding-grid">
          {starters.map((book) => (
            <li key={book.id} className="cap-stack" data-gap="3">
              <div className="cap-stack" data-gap="2">
                <Link to={`/books/${book.slug}`} className="group cap-stack" data-gap="4">
                  <CoverImage
                    src={book.coverUrl}
                    alt={`${book.title} by ${book.author}`}
                    fallbackLabel={book.title}
                    sizes="(min-width: 40rem) 200px, 45vw"
                  />
                  <h2 className="fx-item-title">{book.title}</h2>
                </Link>
                <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                  {book.author}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void startReading(book)}
                disabled={savingId !== null}
                className="cap-btn"
                data-size="sm"
                data-block
              >
                {savingId === book.id
                  ? "Adding..."
                  : book.readable
                    ? "Start reading"
                    : "I’m reading this"}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="cap-muted">
          <Link to="/books" className="link">
            Browse the library
          </Link>{" "}
          to pick your first book.
        </p>
      )}

      <div>
        <button type="button" onClick={() => void navigate("/today")} className="fx-text-btn">
          Skip for now
        </button>
      </div>
    </Frame>
  );
}

export const handle = { hydrate: true };
