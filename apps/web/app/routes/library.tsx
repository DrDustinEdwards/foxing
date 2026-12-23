import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import {
  goalPeriodLabel,
  useCreateShelf,
  useDeleteGoal,
  useDeleteUpload,
  useDeleteShelf,
  useGoals,
  useLibrary,
  useShelves,
  useStreak,
  useUploadBook,
} from "@foxing/client";
import type { GoalWithProgress, LibraryEntry, Shelf, ShelfStatus, Streak } from "@foxing/types";
import { type ReactNode, useState } from "react";
import { ButtonLink, Link } from "capsomer/react/link";
import { Meter } from "capsomer/react/meter";
import "capsomer/meter.css";
import { Tabs, TabsList, TabsTrigger } from "capsomer/react/tabs";
import { BookStatusControl } from "~/components/book-status-control";
import { BoughtBooks } from "~/components/finished-book";
import { CoverImage } from "~/components/cover-image";
import { GoalPeriodSelect, TargetInput, useGoalDraft } from "~/components/goal-form";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState, FormError } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { loadLibraryData } from "~/lib/library.server";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/library";
import { noindexPageMeta } from "~/lib/seo";

const STATUS_TABS: { value: ShelfStatus; label: string }[] = [
  { value: "reading", label: "Reading" },
  { value: "want", label: "Want to read" },
  { value: "finished", label: "Finished" },
  { value: "paused", label: "Paused" },
  { value: "abandoned", label: "Abandoned" },
];

const EMPTY_COPY: Record<ShelfStatus, string> = {
  reading: "Nothing in progress.",
  want: "Your shelf is empty.",
  finished: "No books finished yet.",
  paused: "No paused books.",
  abandoned: "No abandoned books.",
};

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user } = await requireProfile(env, request);
  return loadLibraryData(env, user.id);
}

export function meta() {
  return noindexPageMeta("Your library | Foxing");
}

export default function Library({ loaderData }: Route.ComponentProps) {
  const library = useLibrary(loaderData.library).data;
  const shelves = useShelves(loaderData.shelves).data;
  const goals = useGoals(loaderData.goals).data;
  const streak = useStreak(loaderData.streak).data;
  const [tab, setTab] = useState<ShelfStatus>("reading");

  const counts = library.reduce<Record<string, number>>((acc, e) => {
    acc[e.status] = (acc[e.status] ?? 0) + 1;
    return acc;
  }, {});
  const shown = library.filter((e) => e.status === tab);

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-spread" data-gap="4" data-align="end">
          <h1 className="cap-title" data-size="1">
            Your library
          </h1>
          <div className="cap-cluster" data-gap="3">
            <ButtonLink to="/import" className="cap-keep">
              Import
            </ButtonLink>
            <ButtonLink to="/diary" className="cap-keep">
              Diary
            </ButtonLink>
          </div>
        </div>
        <UploadBook />

        <div className="fx-library-grid">
          <div className="cap-stack" data-gap="6">
            <Tabs value={tab} onValueChange={(v) => setTab(v as ShelfStatus)}>
              <TabsList aria-label="Reading status">
                {STATUS_TABS.map((t) => (
                  <TabsTrigger
                    key={t.value}
                    value={t.value}
                    id={`library-tab-${t.value}`}
                    aria-controls="library-panel"
                    count={counts[t.value] || undefined}
                  >
                    {t.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>

            <div
              role="tabpanel"
              id="library-panel"
              aria-labelledby={`library-tab-${tab}`}
              tabIndex={0}
            >
              {shown.length === 0 ? (
                <EmptyState title={EMPTY_COPY[tab]}>
                  <Link to="/books" className="cap-btn">
                    Find a book
                  </Link>
                </EmptyState>
              ) : (
                <div className="fx-library-grid-2">
                  {shown.map((e) => (
                    <div
                      key={e.bookId}
                      className="cap-card cap-stack fx-library-card-2"
                      data-gap="5"
                    >
                      <BookLink entry={e} className="relative block">
                        <CoverImage
                          src={e.coverUrl}
                          alt={`Cover of ${e.title}`}
                          fallbackLabel={e.title}
                          sizes="(min-width: 64rem) 200px, (min-width: 40rem) 30vw, 45vw"
                        />
                        {e.status === "paused" || e.status === "abandoned" ? (
                          <span className="fx-library-label-2">
                            {e.status === "paused" ? "Paused" : "Abandoned"}
                          </span>
                        ) : null}
                        {e.status === "reading" && e.progressPct > 0 ? (
                          <span
                            className="fx-library-label-3"
                            role="progressbar"
                            aria-label="Reading progress"
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={Math.min(100, Math.round(e.progressPct))}
                            aria-valuetext={`${Math.min(100, Math.round(e.progressPct))}% read`}
                          >
                            <span
                              className="block fx-library-label-4"
                              style={{ width: `${Math.min(100, e.progressPct)}%` }}
                            />
                          </span>
                        ) : null}
                      </BookLink>
                      <div className="cap-stack fx-library-box" data-gap="2">
                        <BookLink entry={e} className="fx-library-link-2">
                          {e.title}
                        </BookLink>
                        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                          {waiting(e) ? (e.fileProblem ?? "Adding…") : e.author}
                        </p>
                      </div>
                      <div className="fx-library-box">
                        {isUploadSlug(e.slug) ? <RemoveUpload bookId={e.bookId} /> : null}
                        {waiting(e) ? null : (
                          <BookStatusControl
                            book={{
                              id: e.bookId,
                              slug: e.slug,
                              title: e.title,
                              author: e.author,
                              coverUrl: e.coverUrl,
                            }}
                            currentStatus={e.status}
                            signedIn
                            loginHref={SIGN_IN_PATH}
                          />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Sidebar: streak, goals, shelves */}
          <aside className="cap-stack" data-gap="6">
            <BoughtBooks />
            <StreakCard streak={streak} />
            <GoalsCard goals={goals} />
            <ShelvesCard shelves={shelves} />
          </aside>
        </div>
      </Container>
    </PageShell>
  );
}

// An uploaded book or a writer's release opens straight in the reader: it has no public page. Its slug starts u_ or r_, which no
// catalog slug does.
const isUploadSlug = (slug: string) => slug.startsWith("u_");
const bookHref = (slug: string) => (/^[ru]_/.test(slug) ? `/read/${slug}` : `/books/${slug}`);
/** An upload still being unpacked, or one that could not be. */
const waiting = (e: LibraryEntry) => e.fileStatus !== null && e.fileStatus !== "ready";

/** A book's cover or title; a link once there is something to open. */
function BookLink({
  entry,
  className,
  children,
}: {
  entry: LibraryEntry;
  className: string;
  children: ReactNode;
}) {
  if (waiting(entry)) return <div className={className}>{children}</div>;
  return (
    <Link to={bookHref(entry.slug)} className={className}>
      {children}
    </Link>
  );
}

function UploadBook() {
  const upload = useUploadBook();
  return (
    <div className="cap-stack" data-gap="2">
      <label className="cap-btn" data-variant="secondary">
        {upload.pending ? "Uploading…" : "Add your own book"}
        <input
          type="file"
          accept=".epub,application/epub+zip"
          hidden
          disabled={upload.pending}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) upload.fire(file);
          }}
        />
      </label>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        A DRM-free EPUB, up to 40 MB. It stays private to you.
      </p>
      <FormError error={upload.error} />
    </div>
  );
}

function RemoveUpload({ bookId }: { bookId: string }) {
  const remove = useDeleteUpload();
  return (
    <button
      type="button"
      className="cap-btn"
      data-variant="quiet"
      disabled={remove.pending}
      onClick={() => remove.fire({ bookId })}
    >
      Remove upload
    </button>
  );
}

function StreakCard({ streak: s }: { streak: Streak }) {
  return (
    <section className="cap-card">
      <h2 className="cap-title" data-size="3">
        Reading streak
      </h2>
      <dl className="cap-text fx-library-grid-3" data-align="center">
        {[
          { k: "Current", v: s.currentStreak },
          { k: "Longest", v: s.longestStreak },
          { k: "Finished", v: s.totalBooksFinished },
        ].map((x) => (
          <div key={x.k} className="fx-stat">
            <dt className="cap-text" data-size="tiny" data-tone="dim" data-face="ui">
              {x.k}
            </dt>
            <dd className="cap-title" data-size="3">
              {x.v}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function GoalsCard({ goals }: { goals: GoalWithProgress[] }) {
  const draft = useGoalDraft();
  const remove = useDeleteGoal();
  const error = draft.error ?? remove.error;

  return (
    <section className="cap-card cap-stack" data-gap="5">
      <div className="cap-stack" data-gap="3">
        <h2 className="cap-title" data-size="3">
          Reading goals
        </h2>
        {goals.length === 0 ? (
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            No goals set.
          </p>
        ) : (
          <ul className="cap-stack" data-gap="4">
            {goals.map(({ goal, progress }) => (
              <li key={goal.id} className="cap-stack" data-gap="2">
                <div className="fx-library-row">
                  <span>
                    {goal.target} {goal.type} in {goalPeriodLabel(goal)}
                  </span>
                  <button
                    type="button"
                    onClick={() => remove.fire({ id: goal.id })}
                    className="fx-library-btn"
                  >
                    Remove
                  </button>
                </div>
                <Meter
                  label="Progress"
                  value={progress}
                  max={goal.target}
                  valueText={`${progress} of ${goal.target} ${goal.type} in ${goalPeriodLabel(goal)}`}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="cap-stack" data-gap="3">
        <div className="fx-library-row-2">
          <TargetInput label="Books" value={draft.target} onChange={draft.setTarget} />
          <GoalPeriodSelect value={draft.period} onChange={draft.setPeriod} />
          <button
            type="button"
            onClick={draft.add}
            disabled={draft.pending}
            className="cap-btn"
            data-size="sm"
          >
            Set
          </button>
        </div>
        {draft.pending ? (
          <p className="fx-library-text" role="status">
            Saving...
          </p>
        ) : null}
        <FormError error={error} />
      </div>
    </section>
  );
}

function ShelvesCard({ shelves }: { shelves: Shelf[] }) {
  const [name, setName] = useState("");
  const create = useCreateShelf();
  const remove = useDeleteShelf();
  const error = create.error ?? remove.error;

  async function addShelf() {
    if (!name.trim()) return;
    if (await create.run({ name: name.trim() })) setName("");
  }

  return (
    <section className="cap-card cap-stack" data-gap="5">
      <div className="cap-stack" data-gap="3">
        <h2 className="cap-title" data-size="3">
          Shelves
        </h2>
        {shelves.length === 0 ? (
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            No shelves yet.
          </p>
        ) : (
          <ul className="fx-library-stack">
            {shelves.map((s) => (
              <li key={s.id} className="fx-library-row">
                <Link to={`/shelves/${s.id}`} className="hover-accent">
                  {s.name}
                </Link>
                <button
                  type="button"
                  onClick={() => remove.fire({ id: s.id })}
                  className="fx-library-btn"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="cap-stack" data-gap="3">
        <div className="fx-library-row-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New shelf"
            aria-label="New shelf"
            className="cap-input fx-library-input-2"
          />
          <button
            type="button"
            onClick={() => void addShelf()}
            disabled={create.pending}
            className="cap-btn"
            data-size="sm"
          >
            Add
          </button>
        </div>
        {create.pending ? (
          <p className="fx-library-text" role="status">
            Saving...
          </p>
        ) : null}
        <FormError error={error} />
      </div>
    </section>
  );
}

export const handle = { hydrate: true };
