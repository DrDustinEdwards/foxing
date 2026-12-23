// What a read's page shows of its general talk: threads any seat starts, and the polls and meetings its leaders set up. A book
// club's page shows the same three; there any member starts a poll or a meeting, and the threads can be searched.
import {
  useClosePoll,
  useCreateMeeting,
  useCreatePoll,
  useCreateThread,
  useReadThreads,
  useRsvp,
  useVotePoll,
} from "@foxing/client";
import type { ReadMeeting, ReadPoll, ReadThreadItem } from "@foxing/types";
import { ChartFrame } from "capsomer/react/chart-frame";
import { Link } from "capsomer/react/link";
import { Poll } from "capsomer/react/poll";
import pollCss from "capsomer/poll.css?url";
import { Time } from "capsomer/react/time";
import { useNow } from "capsomer/react/hooks";
import { useState } from "react";
import { MeetingMoney } from "~/components/clubs/club-money";
import { FormError, Waiting } from "~/components/ui";
import { pollChart } from "~/lib/reading-charts";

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

export function PollsSection({
  readId,
  polls,
  leads,
  member,
}: {
  readId: string;
  polls: ReadPoll[];
  /** The people leading make and close polls; every seat votes. */
  leads: boolean;
  /** In a book club: the viewer's id. Any member starts a poll there and closes their own. */
  member?: string;
}) {
  const createPoll = useCreatePoll();
  const vote = useVotePoll();
  const close = useClosePoll();
  const pending = createPoll.pending || vote.pending || close.pending;
  const [open, setOpen] = useState(false);
  const [optionCount, setOptionCount] = useState(2);

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const options = Array.from({ length: optionCount }, (_, i) => {
      const label = String(form.get(`opt${i}`) ?? "").trim();
      return label ? { id: `o${i}`, label } : null;
    }).filter((o): o is { id: string; label: string } => o !== null);
    const r = await createPoll.run({
      readId,
      title: String(form.get("title") ?? "").trim(),
      pollType: "single",
      options,
    });
    if (r) setOpen(false);
  }

  return (
    <section className="cap-stack" data-gap="4">
      <div className="cap-spread" data-gap="4" data-align="center">
        <h2 className="cap-title" data-size="3">
          Polls
        </h2>
        {leads || member ? (
          <button type="button" onClick={() => setOpen((v) => !v)} className="fx-club-schedule-btn">
            {open ? "Cancel" : "New poll"}
          </button>
        ) : null}
      </div>

      {open ? (
        <form onSubmit={(e) => void create(e)} className="cap-card fx-club-schedule-card">
          <input
            name="title"
            required
            placeholder="Poll question"
            aria-label="Poll question"
            className="cap-input"
          />
          {Array.from({ length: optionCount }, (_, i) => (
            <input
              // An index key: options are only appended, never removed or reordered, and the field name opt{i} is positional too.
              key={i}
              name={`opt${i}`}
              required={i < 2}
              placeholder={`Option ${i + 1}`}
              aria-label={`Option ${i + 1}`}
              className="cap-input"
            />
          ))}
          <div className="cap-cluster" data-gap="4">
            {optionCount < 6 ? (
              <button
                type="button"
                onClick={() => setOptionCount((n) => n + 1)}
                className="fx-club-schedule-btn-2"
              >
                Add option
              </button>
            ) : null}
            <button
              type="submit"
              disabled={pending}
              className="cap-btn"
              data-variant="primary"
              data-size="sm"
            >
              Create poll
            </button>
          </div>
          <FormError error={createPoll.error} />
        </form>
      ) : null}

      {polls.length === 0 ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          No polls yet.
        </p>
      ) : (
        <div className="cap-stack" data-gap="5">
          <link rel="stylesheet" href={pollCss} precedence="default" />
          {polls.map((poll) => {
            const total = Object.values(poll.tallies).reduce((a, b) => a + b, 0);
            return (
              <div key={poll.id} className="cap-card cap-stack" data-gap="5">
                <div className="cap-spread" data-gap="4" data-align="center">
                  <p className="cap-text" data-tone="ink" data-weight="strong" data-face="ui">
                    {poll.title}
                  </p>
                  {poll.isClosed ? (
                    <span className="fx-club-schedule-caps">Closed</span>
                  ) : leads || poll.createdBy === member ? (
                    <button
                      type="button"
                      onClick={() => close.fire({ readId, pollId: poll.id })}
                      disabled={pending}
                      className="fx-club-schedule-btn-3"
                    >
                      Close poll
                    </button>
                  ) : null}
                </div>
                <Poll
                  label={poll.title}
                  options={poll.options.map((opt) => ({
                    id: opt.id,
                    label: opt.label,
                    votes: poll.tallies[opt.id] ?? 0,
                  }))}
                  mine={poll.myVote ?? []}
                  closed={poll.isClosed}
                  pending={pending}
                  onVote={(id) => vote.fire({ readId, pollId: poll.id, ranks: [id] })}
                />
                {total > 0 ? (
                  <ChartFrame
                    draw={pollChart(
                      poll.id,
                      poll.options.map((o) => ({ label: o.label, votes: poll.tallies[o.id] ?? 0 })),
                      poll.isClosed,
                    )}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      )}
      <FormError error={vote.error ?? close.error} />
    </section>
  );
}

export function MeetingsSection({
  readId,
  meetings,
  leads,
  viewerId,
  sets,
  owner,
}: {
  readId: string;
  meetings: ReadMeeting[];
  /** May add a meeting: a read's leaders, and in a book club every member. */
  leads: boolean;
  /** The viewer, where the page shows a meeting's price or shared cost; `sets` when they lead and may set it, `owner` when the money is theirs. */
  viewerId?: string;
  sets?: boolean;
  owner?: boolean;
}) {
  const now = useNow(60_000);
  const createMeeting = useCreateMeeting();
  const rsvp = useRsvp();
  const [open, setOpen] = useState(false);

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
    <section className="cap-stack" data-gap="4">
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
              {viewerId ? (
                <MeetingMoney
                  meeting={m}
                  leads={!!sets}
                  owner={!!owner}
                  viewerId={viewerId}
                  mayPay={!m.isCancelled && m.meetingDate > now}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <FormError error={rsvp.error} />
    </section>
  );
}
