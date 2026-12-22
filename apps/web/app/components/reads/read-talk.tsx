// What a read's page shows of its general talk: threads any seat starts (its polls are polls.tsx, its meetings meetings.tsx).
// A book club's page shows the same; there the threads can be searched.
import { useCreateThread, useReadThreads } from "@foxing/client";
import type { ReadThreadItem } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { useState } from "react";
import { FormError } from "~/components/ui";

export function ThreadsSection({
  readId,
  slug,
  threads,
  canWrite,
  search = false,
  base,
}: {
  /** Where its thread pages live when that is not under the read: a book's forum. */
  base?: string;
  readId: string;
  slug: string;
  threads: ReadThreadItem[];
  canWrite: boolean;
  /** A box that finds threads by their title or by what was said in them. */
  search?: boolean;
}) {
  const { run, error, pending } = useCreateThread();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const asked = q.trim();
  const found = useReadThreads(readId, asked, asked.length > 0);
  const shown = asked ? (found.data?.pages.flatMap((p) => p.threads) ?? []) : threads;

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const r = await run({
      readId,
      title: String(form.get("title") ?? "").trim(),
      body: String(form.get("body") ?? "").trim() || undefined,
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

      {search && (threads.length > 0 || asked) ? (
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
            : found.isPending
              ? "Searching..."
              : found.isError
                ? "The search did not work. Try again."
                : "Nothing mentions that."}
        </p>
      ) : (
        <ul className="cap-stack" data-gap="3">
          {shown.map((t) => (
            <li key={t.id}>
              <Link to={`${base ?? `/reads/${slug}`}/t/${t.id}`}>
                <div className="cap-card">
                  {t.type === "announcement" || t.isPinned ? (
                    <p className="fx-club-sections-caps">
                      {t.type === "announcement" ? "Announcement" : "Pinned"}
                    </p>
                  ) : null}
                  <p className="cap-text" data-tone="ink" data-face="ui">
                    {t.title}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
