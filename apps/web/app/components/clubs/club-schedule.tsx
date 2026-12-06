import {
  useAddSchedule,
  useClosePoll,
  useCreateMeeting,
  useCreatePoll,
  useRsvp,
  useVotePoll,
} from "@foxing/client";
import type { ClubMeetingItem, ClubPollItem, ClubScheduleItem } from "@foxing/types";
import { ChartFrame } from "capsomer/react/chart-frame";
import { Poll } from "capsomer/react/poll";
import pollCss from "capsomer/poll.css?url";
import { Time } from "capsomer/react/time";
import { useEffect, useState } from "react";
import { pollChart } from "~/lib/reading-charts";
import { ErrorText } from "./club-sections";
import { useHydrated } from "capsomer/react/hooks";

export function PollsSection({
  clubId,
  polls,
  canModerate,
  viewerId,
}: {
  clubId: string;
  polls: ClubPollItem[];
  canModerate: boolean;
  viewerId: string;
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
      clubId,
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
        <button type="button" onClick={() => setOpen((v) => !v)} className="fx-club-schedule-btn">
          {open ? "Cancel" : "New poll"}
        </button>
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
          <ErrorText error={createPoll.error} />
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
                  ) : canModerate || poll.createdBy === viewerId ? (
                    <button
                      type="button"
                      onClick={() => close.fire({ clubId, pollId: poll.id })}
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
                  onVote={(id) => vote.fire({ clubId, pollId: poll.id, ranks: [id] })}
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
      <ErrorText error={vote.error ?? close.error} />
    </section>
  );
}

export function MeetingsSection({
  clubId,
  meetings,
}: {
  clubId: string;
  meetings: ClubMeetingItem[];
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
      clubId,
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
        <button type="button" onClick={() => setOpen((v) => !v)} className="fx-club-schedule-btn">
          {open ? "Cancel" : "Add"}
        </button>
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
          <ErrorText error={createMeeting.error} />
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
                      onClick={() => rsvp.fire({ clubId, meetingId: m.id, status: s })}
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
      <ErrorText error={rsvp.error} />
    </section>
  );
}

export function ScheduleSection({
  clubId,
  schedule,
  canModerate,
}: {
  clubId: string;
  schedule: ClubScheduleItem[];
  canModerate: boolean;
}) {
  const { run, error, pending } = useAddSchedule();
  const hydrated = useHydrated();
  // Read after hydration (the server's clock and the browser's differ) and kept current, so a chapter unlocks while the page is open.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the clock is read only in the browser, after hydration
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const unlockDate = new Date(String(form.get("unlock") ?? "")).getTime();
    if (!Number.isFinite(unlockDate)) return;
    const r = await run({
      clubId,
      chapterName: String(form.get("chapter") ?? "").trim(),
      unlockDate,
    });
    if (r) formEl.reset();
  }

  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="4">
        Reading schedule
      </h2>
      {schedule.length === 0 ? (
        <p className="fx-club-schedule-text-2">No schedule set.</p>
      ) : (
        <ul className="cap-stack" data-gap="3">
          {schedule.map((s) => {
            const unlocked = now !== null && s.unlockDate <= now;
            return (
              <li key={s.id} className="fx-club-schedule-card-4">
                <span className="cap-text" data-tone={unlocked ? "ink" : "dim"}>
                  {s.chapterName}
                </span>
                <span className="fx-club-schedule-caps">
                  {unlocked ? "Unlocked" : <Time at={s.unlockDate} format="date" />}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {canModerate ? (
        <form
          onSubmit={(e) => void add(e)}
          className="cap-stack fx-club-schedule-form"
          data-gap="3"
        >
          <input
            name="chapter"
            required
            placeholder="Chapter or section"
            aria-label="Chapter or section"
            className="cap-input"
          />
          <input
            name="unlock"
            type="datetime-local"
            required
            aria-label="Unlock date"
            className="cap-input"
          />
          <button
            type="submit"
            disabled={pending || !hydrated}
            className="cap-btn"
            data-variant="primary"
            data-size="sm"
          >
            Add
          </button>
          <ErrorText error={error} />
        </form>
      ) : null}
    </section>
  );
}
