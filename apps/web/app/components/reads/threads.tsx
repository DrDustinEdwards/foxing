// A read's general threads, on its page, a book club's and a book's forum: start one, search them, and see which hold something new.
import { useCreateThread, useReadThreads } from "@foxing/client";
import type { ReadThreadsPage } from "@foxing/types";
import { useDebounced } from "capsomer/react/form-hooks";
import { Link } from "capsomer/react/link";
import { useState } from "react";
import { plural } from "@drdustinedwards/site-helpers/text";
import { Field, INPUT } from "~/components/form-fields";
import { FormError, ShowMore, Waiting } from "~/components/ui";
import "~/styles/clubs.css";

export function ThreadsSection({
  readId,
  base,
  threads,
  nextCursor,
  canWrite,
  leads = false,
}: ReadThreadsPage & {
  readId: string;
  /** Where its thread pages live: `/reads/:slug`, or a book's talk page. */
  base: string;
  canWrite: boolean;
  /** The people leading may announce: a thread that tells every seat. */
  leads?: boolean;
}) {
  const { run, error, pending } = useCreateThread();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const asked = useDebounced(q.trim(), 250);
  // The server's list is asked for a search, and for the pages after the first.
  const listed = useReadThreads(readId, asked, asked !== "" || nextCursor !== null);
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
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="fx-ui-accent"
          >
            {open ? "Cancel" : "New thread"}
          </button>
        ) : null}
      </div>

      {open ? (
        <form onSubmit={(e) => void create(e)} className="cap-card fx-club-sections-card-2">
          <Field id="thread-title" label="Thread title">
            <input id="thread-title" name="title" required maxLength={240} className={INPUT} />
          </Field>
          <Field id="thread-body" label="First message (optional)">
            <textarea id="thread-body" name="body" rows={2} className={INPUT} />
          </Field>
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
        <Field id="thread-search" label="Search the discussions">
          <input
            id="thread-search"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={120}
            className={INPUT}
          />
        </Field>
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
                    <p className="badge">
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
                    {plural(t.postCount, "post")}
                  </p>
                  <Waiting held={t.held} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <ShowMore list={listed} />
    </section>
  );
}
