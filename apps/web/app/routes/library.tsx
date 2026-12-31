import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import {
  bookFilePath,
  goalIsCurrent,
  useCreateShelf,
  useDeleteShelf,
  useGoals,
  useLibrary,
  useShelves,
  useStreak,
} from "@foxing/client";
import {
  UPLOAD_ACCEPT,
  UPLOAD_HINT,
  UPLOAD_LABEL,
  UPLOAD_REMOVE,
  uploadWaiting,
  uploadWords,
  useDeleteUpload,
  useUploadBooks,
} from "@foxing/client/uploads";
import { views } from "@foxing/core";
import { SHELF_LABELS } from "@foxing/types";
import type { GoalWithProgress, LibraryEntry, Shelf, ShelfStatus, Streak } from "@foxing/types";
import { type ReactNode, useState } from "react";
import { ButtonLink, Link } from "capsomer/react/link";
import { Tabs, TabsList, TabsTrigger } from "capsomer/react/tabs";
import { BookStatusControl } from "~/components/book-status-control";
import { BoughtBooks } from "~/components/finished-book";
import { CoverImage } from "~/components/cover-image";
import { FileButton } from "~/components/file-button";
import { CreateGoal, GoalItem } from "~/components/goal-form";
import { PageShell } from "~/components/page-shell";
import { RemoveButton } from "~/components/remove-button";
import { Container, EmptyState, FormError, ShowMore } from "~/components/ui";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/library";
import { noindexPageMeta } from "~/lib/seo";
import { bookHref } from "~/lib/book-href";
import "~/styles/stats.css";

const STATUS_TABS: ShelfStatus[] = ["reading", "want", "finished", "paused", "abandoned"];

const EMPTY_COPY: Record<ShelfStatus, string> = {
  reading: "Nothing in progress.",
  want: "Your shelf is empty.",
  finished: "No books finished yet.",
  paused: "No paused books.",
  abandoned: "No abandoned books.",
};

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, user, profile } = await requireProfile(context, request);
  const [library, shelves, goals, streak] = await Promise.all([
    views.library(db, user.id, { status: "reading" }),
    views.shelves(db, user.id),
    views.goals(db, user.id),
    views.streak(db, user.id, Date.now(), profile),
  ]);
  return { library, shelves, goals, streak };
}

export function meta() {
  return noindexPageMeta("Your library | Foxing");
}

export default function Library({ loaderData }: Route.ComponentProps) {
  const shelves = useShelves(loaderData.shelves).data;
  const goals = useGoals(loaderData.goals).data;
  const streak = useStreak(loaderData.streak).data;
  const [tab, setTab] = useState<ShelfStatus>("reading");
  const reading = useLibrary("reading", { first: loaderData.library });
  const library = useLibrary(tab);
  const counts = (library.data ?? reading.data)?.pages[0].counts ?? {};
  const shown = library.data?.pages.flatMap((page) => page.books) ?? [];

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <h1 className="fx-head" data-size="page">
          Library
        </h1>
        <UploadBook />

        <div className="fx-library-grid">
          <div className="cap-stack" data-gap="6">
            <Tabs value={tab} onValueChange={(v) => setTab(v as ShelfStatus)}>
              <TabsList aria-label="Reading status" className="fx-shelf-tabs">
                {STATUS_TABS.map((t) => (
                  <TabsTrigger
                    key={t}
                    value={t}
                    id={`library-tab-${t}`}
                    aria-controls="library-panel"
                    count={counts[t] || undefined}
                  >
                    {SHELF_LABELS[t]}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>

            <div
              role="tabpanel"
              id="library-panel"
              className="fx-shelf-panel"
              aria-labelledby={`library-tab-${tab}`}
              tabIndex={0}
            >
              {!library.data ? (
                <p className="fx-small-dim" role="status">
                  {library.isError ? "Your books did not load. Reload the page." : "Loading..."}
                </p>
              ) : shown.length === 0 ? (
                <EmptyState title={EMPTY_COPY[tab]}>
                  <Link to="/books" className="cap-btn">
                    Find a book
                  </Link>
                </EmptyState>
              ) : (
                <div className="fx-grid-2 fx-library-grid-2">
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
                          <span className="fx-ui-small fx-library-label-2">
                            {SHELF_LABELS[e.status]}
                          </span>
                        ) : null}
                      </BookLink>
                      {e.status === "reading" && e.progressPct > 0 ? (
                        <div className="cap-stack fx-library-box" data-gap="2">
                          <progress
                            className="fx-progress"
                            aria-label={`${e.title}: reading progress`}
                            value={Math.min(100, e.progressPct)}
                            max={100}
                          />
                          <span className="fx-small-dim">
                            {Math.min(100, Math.round(e.progressPct))}% read
                          </span>
                        </div>
                      ) : null}
                      <div className="cap-stack fx-library-box" data-gap="2">
                        <BookLink entry={e} className="fx-item-title">
                          {e.title}
                        </BookLink>
                        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                          {uploadWaiting(e) ? uploadWords(e) : e.author}
                        </p>
                      </div>
                      <div className="fx-library-box">
                        {e.fileStatus === "ready" ? (
                          <a
                            className="cap-btn"
                            data-variant="quiet"
                            href={`/api/v1${bookFilePath(e.bookId)}`}
                            download={`${e.title}.epub`}
                          >
                            Download EPUB
                          </a>
                        ) : null}
                        {e.fileStatus !== null ? <RemoveUpload book={e} /> : null}
                        {uploadWaiting(e) ? null : (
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
                            upload={e.fileStatus !== null}
                          />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <ShowMore list={library} />
            </div>

            <section className="fx-block cap-stack" data-gap="4">
              <h2 className="fx-head" data-size="block">
                Bring your list with you
              </h2>
              <p>Goodreads and StoryGraph exports come in with your shelves, dates, and ratings.</p>
              <ButtonLink to="/import">Import a list</ButtonLink>
            </section>
          </div>

          {/* Sidebar: streak, goals, shelves */}
          <aside className="cap-stack" data-gap="6">
            <BoughtBooks />
            {/* A row of zeros says nothing: the card comes with the first day read or book finished. */}
            {streak.longestStreak > 0 || streak.totalBooksFinished > 0 ? (
              <StreakCard streak={streak} />
            ) : null}
            <Goals goals={goals} />
            <ShelvesCard shelves={shelves} />
          </aside>
        </div>
      </Container>
    </PageShell>
  );
}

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
  if (uploadWaiting(entry)) return <div className={className}>{children}</div>;
  return (
    <Link to={bookHref(entry.slug)} className={className}>
      {children}
    </Link>
  );
}

function UploadBook() {
  const upload = useUploadBooks();
  return (
    <div className="cap-stack" data-gap="2" data-align="start">
      <div className="cap-cluster" data-gap="3">
        <FileButton
          accept={UPLOAD_ACCEPT}
          pending={upload.pending}
          onFiles={(f) => void upload.fire(f)}
        >
          {upload.pending
            ? upload.left > 1
              ? `Uploading, ${upload.left} to go...`
              : "Uploading..."
            : UPLOAD_LABEL}
        </FileButton>
        <ButtonLink to="/diary">Diary</ButtonLink>
      </div>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {UPLOAD_HINT}{" "}
        <span className="fx-drop-hint">
          You can add several at once, or drop them on this page.
        </span>{" "}
        <Link to="/own-books" className="link">
          Where can I get books?
        </Link>
      </p>
      {upload.problems.map((problem) => (
        <FormError key={problem} error={problem} />
      ))}
    </div>
  );
}

function RemoveUpload({ book }: { book: LibraryEntry }) {
  const remove = useDeleteUpload();
  return (
    <>
      <RemoveButton
        title={UPLOAD_REMOVE.title(book.title)}
        body={UPLOAD_REMOVE.body}
        className="cap-btn"
        data-variant="quiet"
        disabled={remove.pending}
        remove={() => remove.run({ bookId: book.bookId })}
      >
        {UPLOAD_REMOVE.label}
      </RemoveButton>
      <FormError error={remove.error} />
    </>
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
          <div key={x.k}>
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

function Goals({ goals }: { goals: GoalWithProgress[] }) {
  const [now] = useState(() => new Date());
  const current = goals.filter((g) => goalIsCurrent(g.goal, now));
  return (
    <section className="cap-stack" data-gap="4">
      <div className="cap-spread" data-gap="4" data-align="baseline">
        <h2 className="cap-title" data-size="3">
          Reading goals
        </h2>
        <Link to="/goals" className="cap-text" data-size="small" data-face="ui">
          All goals
        </Link>
      </div>
      {current.length > 0 ? (
        <ul className="cap-stack" data-gap="4">
          {current.map((g) => (
            <GoalItem key={g.goal.id} row={g} active now={now} />
          ))}
        </ul>
      ) : null}
      <CreateGoal />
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
          <ul className="cap-stack" data-gap="3">
            {shelves.map((s) => (
              <li key={s.id} className="fx-between fx-ui">
                <Link to={`/shelves/${s.id}`} className="hover-accent">
                  {s.name}
                </Link>
                <RemoveButton
                  title={`Remove the shelf ${s.name}?`}
                  body="The books on it stay in your library."
                  className="fx-text-btn"
                  disabled={remove.pending}
                  remove={() => remove.run({ id: s.id })}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="cap-stack" data-gap="3">
        <form
          className="cap-cluster"
          data-gap="3"
          onSubmit={(e) => {
            e.preventDefault();
            void addShelf();
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New shelf"
            aria-label="New shelf"
            className="cap-input fx-library-input-2"
          />
          <button type="submit" disabled={create.pending} className="cap-btn" data-size="sm">
            Add
          </button>
        </form>
        {create.pending ? (
          <p className="fx-small-dim" role="status">
            Saving...
          </p>
        ) : null}
        <FormError error={error} />
      </div>
    </section>
  );
}

export const handle = { hydrate: true };
