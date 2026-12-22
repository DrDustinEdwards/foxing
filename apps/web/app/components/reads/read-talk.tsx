// What a read's page shows beside its threads (threads.tsx): the polls and meetings its leaders set up. A book club's page shows
// the same; there any member starts a poll or a meeting.
import {
  useClosePoll,
  useCreateMeeting,
  useCreatePoll,
  useRsvp,
  useVotePoll,
} from "@foxing/client";
import type { ReadMeeting, ReadPoll } from "@foxing/types";
import { ChartFrame } from "capsomer/react/chart-frame";
import { Poll } from "capsomer/react/poll";
import pollCss from "capsomer/poll.css?url";
import { Time } from "capsomer/react/time";
import { useState } from "react";
import { FormError } from "~/components/ui";
import { pollChart } from "~/lib/reading-charts";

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
}: {
  readId: string;
  meetings: ReadMeeting[];
  /** May add a meeting: a read's leaders, and in a book club every member. */
  leads: boolean;
}) {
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
            </li>
          ))}
        </ul>
      )}
      <FormError error={rsvp.error} />
    </section>
  );
}
