// A read's general threads, on its page, a book club's and a book's forum: start one, search them, and see which hold something new.
import { useCreateThread, useReadThreads } from "@foxing/client";
import type { ReadThreadItem } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { useState } from "react";
import { FormError, Waiting } from "~/components/ui";

/** The page that comes with the read's own; a list this long has more behind it. */
const FIRST = 50;

export function ThreadsSection({
  readId,
  base,
  threads,
  canWrite,
  leads = false,
}: {
  readId: string;
  /** Where its thread pages live: `/reads/:slug`, or a book's talk page. */
  base: string;
  threads: ReadThreadItem[];
  canWrite: boolean;
  /** The people leading may announce: a thread that tells every seat. */
  leads?: boolean;
}) {
  const { run, error, pending } = useCreateThread();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const asked = q.trim();
  // The server's list is asked for a search, and for the pages after the first.
  const listed = useReadThreads(readId, asked, asked.length > 0 || threads.length >= FIRST);
  const shown = listed.data?.pages.flatMap((p) => p.threads) ?? (asked ? [] : threads);

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const r = await run({
      readId,
      title: String(form.get("title") ?? "").trim(),
      body: String(form.get("body") ?? "").trim() || undefined,
      hasSpoilers: form.get("spoilers") === "on",
      type: form.get("announce") === "on" ? "announcement" : undefined,
    });
    if (r) setOpen(false);
  }

  return (
    <section className="cap-stack" data-gap="4">
      <div className="cap-spread" data-gap="4" data-align="center">
        <h2 className="cap-title" data-size="3">
          Discussions
        </h2>
        {canWrite ? (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="fx-club-sections-btn-2"
          >
            {open ? "Cancel" : "New thread"}
          </button>
        ) : null}
      </div>

      {open ? (
        <form onSubmit={(e) => void create(e)} className="cap-card fx-club-sections-card-2">
          <input
            name="title"
            required
            placeholder="Thread title"
            aria-label="Thread title"
            className="cap-input"
          />
          <textarea
            name="body"
            rows={2}
            placeholder="Start the discussion (optional)"
            aria-label="First message"
            className="cap-input"
          />
          <label className="cap-cluster" data-gap="3">
            <input type="checkbox" name="spoilers" />
            <span className="cap-text" data-size="small" data-face="ui">
              Gives something away: cover it until a reader asks
            </span>
          </label>
          {leads ? (
            <label className="cap-cluster" data-gap="3">
              <input type="checkbox" name="announce" />
              <span className="cap-text" data-size="small" data-face="ui">
                Announce it: everyone here is told
              </span>
            </label>
          ) : null}
          <button
            type="submit"
            disabled={pending}
            className="cap-btn"
            data-variant="primary"
            data-size="sm"
          >
            Post thread
          </button>
          <FormError error={error} />
        </form>
      ) : null}

      {threads.length > 0 || asked ? (
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={120}
          placeholder="Search the discussions"
          aria-label="Search the discussions"
          className="cap-input"
        />
      ) : null}

      {shown.length === 0 ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui" role="status">
          {!asked
            ? "No discussions yet."
            : listed.isPending
              ? "Searching..."
              : listed.isError
                ? "The search did not work. Try again."
                : "Nothing mentions that."}
        </p>
      ) : (
        <ul className="cap-stack" data-gap="3">
          {shown.map((t) => (
            <li key={t.id}>
              <Link to={`${base}/t/${t.id}`}>
                <div className="cap-card">
                  {t.type === "announcement" || t.isPinned || t.unread ? (
                    <p className="fx-club-sections-caps">
                      {[
                        t.unread ? "New" : null,
                        t.type === "announcement" ? "Announcement" : t.isPinned ? "Pinned" : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  ) : null}
                  <p className="cap-text" data-tone="ink" data-face="ui">
                    {t.title}
                  </p>
                  <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                    {t.postCount === 1 ? "1 post" : `${t.postCount} posts`}
                  </p>
                  <Waiting held={t.held} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {listed.hasNextPage ? (
        <button
          type="button"
          className="fx-club-sections-btn-2"
          disabled={listed.isFetchingNextPage}
          onClick={() => void listed.fetchNextPage()}
        >
          {listed.isFetchingNextPage ? "Loading..." : "Show more"}
        </button>
      ) : null}
    </section>
  );
}
