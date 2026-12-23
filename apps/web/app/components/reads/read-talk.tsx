// What a read's page shows of its general talk: threads any seat starts and the meetings its leaders set up (its polls are
// polls.tsx). A book club's page shows the same; there any member starts a meeting, and the threads can be searched.
import { useCreateMeeting, useCreateThread, useReadThreads, useRsvp } from "@foxing/client";
import type { ReadMeeting, ReadThreadItem } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { FormError, Waiting } from "~/components/ui";
import { toField } from "~/lib/read-form";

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
                  <Waiting held={t.held} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function MeetingsSection({
  readId,
  meetings,
  leads,
}: {
  readId: string;
  meetings: ReadMeeting[];
  /** May add a meeting: a read's leaders, and in a book club every member. */
  leads: boolean;
}) {
  const createMeeting = useCreateMeeting();
  const rsvp = useRsvp();
  // "Plan a meeting for" under a closed date poll comes here with the winning date.
  const [params] = useSearchParams();
  const asked = Number(params.get("meet"));
  const from = leads && Number.isFinite(asked) && asked > 0 ? toField(asked) : undefined;
  const [open, setOpen] = useState(!!from);

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const meetingDate = new Date(String(form.get("date") ?? "")).getTime();
    // A blank or unreadable date is refused, not turned into "now".
    if (!Number.isFinite(meetingDate)) return;
    const r = await createMeeting.run({
      readId,
      title: String(form.get("title") ?? "").trim(),
      meetingDate,
    });
    if (r) setOpen(false);
  }

  return (
    <section className="cap-stack" data-gap="4" id="meetings">
      <div className="cap-spread" data-gap="4" data-align="center">
        <h2 className="cap-title" data-size="4">
          Meetings
        </h2>
        {leads ? (
          <button type="button" onClick={() => setOpen((v) => !v)} className="fx-club-schedule-btn">
            {open ? "Cancel" : "Add"}
          </button>
        ) : null}
      </div>
      {open ? (
        <form onSubmit={(e) => void create(e)} className="cap-card fx-club-schedule-card-2">
          <input
            name="title"
            required
            placeholder="Meeting title"
            aria-label="Meeting title"
            className="cap-input"
          />
          <input
            name="date"
            type="datetime-local"
            defaultValue={from}
            required
            aria-label="Meeting date and time"
            className="cap-input"
          />
          <button
            type="submit"
            disabled={createMeeting.pending}
            className="cap-btn"
            data-variant="primary"
            data-size="sm"
          >
            Schedule
          </button>
          <FormError error={createMeeting.error} />
        </form>
      ) : null}
      {meetings.length === 0 ? (
        <p className="fx-club-schedule-text-2">No meetings scheduled.</p>
      ) : (
        <ul className="cap-stack" data-gap="3">
          {meetings.map((m) => (
            <li key={m.id} className="cap-card cap-stack fx-club-schedule-card-3" data-gap="5">
              <div className="cap-stack" data-gap="3">
                <p className="fx-club-schedule-text-3">{m.title}</p>
                {/* The viewer's zone, named, with UTC beside it, so members in other zones read the same
                  moment; Capsomer's Time hydrates cleanly from the server's UTC. */}
                <p className="cap-text" data-size="tiny" data-tone="dim" data-face="ui">
                  <Time at={m.meetingDate} format="exact" />
                </p>
              </div>
              {!m.isCancelled ? (
                <div className="fx-club-schedule-row">
                  {(["going", "maybe", "not_going"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => rsvp.fire({ readId, meetingId: m.id, status: s })}
                      aria-pressed={m.myRsvp === s}
                      className="cap-chip"
                    >
                      {s === "not_going" ? "Can't" : s}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="cap-text" data-size="tiny" data-tone="dim" data-face="ui">
                  Canceled
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <FormError error={rsvp.error} />
    </section>
  );
}
