// A read's or a book club's polls: every seat votes, in secret; the people leading make and close them, and in a book club any
// member starts one and closes their own. A closed poll says how it came out, and in a club its winning book starts the next read.
import { useClosePoll, useVotePoll } from "@foxing/client";
import { useStartClubRead } from "@foxing/client/book-clubs";
import { pollBallot, pollLine, pollOutcome, pressed } from "@foxing/client/talk-words";
import type { ReadPoll } from "@foxing/types";
import { ChartFrame } from "capsomer/react/chart-frame";
import { Link } from "capsomer/react/link";
import { Poll } from "capsomer/react/poll";
import pollCss from "capsomer/poll.css?url";
import { Time } from "capsomer/react/time";
import { lazy, Suspense, useState } from "react";
import { FormError } from "~/components/ui";
import { pollChart } from "~/lib/reading-charts";

const PollForm = lazy(() => import("./poll-form"));

/** The ballot of a ranked or pick-several poll: choose in order, then cast. A ranked ballot may stop short of ranking everything. */
function Ballot({
  poll,
  ballot: { ranked, most, help },
  pending,
  onCast,
}: {
  poll: ReadPoll;
  ballot: NonNullable<ReturnType<typeof pollBallot>>;
  pending: boolean;
  onCast: (ranks: string[]) => void;
}) {
  const [picked, setPicked] = useState<string[]>(poll.myVote ?? []);
  return (
    <div className="cap-stack" data-gap="3">
      <p className="cap-text" data-size="small" data-tone="muted">
        {help}
      </p>
      <ul className="cap-stack" data-gap="2">
        {poll.options.map((o) => {
          const place = picked.indexOf(o.id);
          return (
            <li key={o.id}>
              <button
                type="button"
                className="cap-chip"
                aria-pressed={place >= 0}
                disabled={pending || (place < 0 && picked.length >= most)}
                onClick={() => setPicked((list) => pressed(list, o.id, most))}
              >
                {ranked && place >= 0 ? `${place + 1}. ` : ""}
                {o.label}
              </button>
            </li>
          );
        })}
      </ul>
      <div>
        <button
          type="button"
          className="cap-btn"
          data-variant="primary"
          data-size="sm"
          disabled={pending || picked.length === 0}
          onClick={() => onCast(picked)}
        >
          {poll.myVote ? "Change my vote" : "Cast my vote"}
        </button>
      </div>
    </div>
  );
}

/** How a closed poll came out, in words; a ranked poll also says who was struck out in each round. */
function Outcome({ poll }: { poll: ReadPoll }) {
  const outcome = pollOutcome(poll);
  if (!outcome) return null;
  return (
    <div className="cap-stack" data-gap="2">
      <p className="cap-text" data-weight="strong" data-face="ui">
        {outcome.words}
      </p>
      {outcome.rounds.length > 0 ? (
        <ol className="cap-stack" data-gap="1">
          {outcome.rounds.map((words) => (
            <li key={words} className="cap-text" data-size="small" data-tone="muted">
              {words}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

/** Under a closed poll: the read its winning book started, or for the club's leaders the way to start it or plan the winning date. */
function Winner({ poll, clubId }: { poll: ReadPoll; clubId?: string }) {
  const start = useStartClubRead();
  if (poll.started)
    return (
      <p className="cap-text" data-face="ui">
        The club is reading it:{" "}
        <Link to={`/reads/${poll.started.slug ?? ""}`} className="fx-club-thread-link">
          {poll.started.title}
        </Link>
      </p>
    );
  const winners = pollOutcome(poll)?.winners ?? [];
  if (winners.length === 0 || !clubId) return null;
  return (
    <div className="cap-cluster" data-gap="3">
      {winners.map((o) =>
        o.bookId ? (
          <button
            key={o.id}
            type="button"
            className="cap-btn"
            data-size="sm"
            disabled={start.pending}
            onClick={() => start.fire({ clubId, bookId: o.bookId ?? "", fromPollId: poll.id })}
          >
            Start reading {o.label}
          </button>
        ) : o.startsAt ? (
          <Link key={o.id} to={`?meet=${o.startsAt}#meetings`} className="fx-club-thread-link">
            Plan a meeting for {o.label}
          </Link>
        ) : null,
      )}
      <FormError error={start.error} />
    </div>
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
  const vote = useVotePoll();
  const close = useClosePoll();
  const pending = vote.pending || close.pending;
  const [open, setOpen] = useState(false);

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
        <Suspense fallback={null}>
          <PollForm readId={readId} club={!!member} onDone={() => setOpen(false)} />
        </Suspense>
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
            const ballot = pollBallot(poll);
            const books = poll.options.filter((o) => o.book);
            return (
              <div key={poll.id} className="cap-card cap-stack" data-gap="5">
                <div className="cap-spread" data-gap="4" data-align="center">
                  <div className="cap-stack" data-gap="1">
                    <p className="cap-text" data-tone="ink" data-weight="strong" data-face="ui">
                      {poll.title}
                    </p>
                    <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                      {pollLine(poll)}
                      {poll.closesAt && !poll.isClosed ? (
                        <>
                          {" "}
                          · closes <Time at={poll.closesAt} format="exact" />
                        </>
                      ) : null}
                    </p>
                  </div>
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
                {books.length > 0 ? (
                  <p className="cap-text" data-size="small" data-face="ui">
                    Look inside:{" "}
                    {books.map((o, i) => (
                      <span key={o.id}>
                        {i > 0 ? " · " : ""}
                        <Link to={`/books/${o.book?.slug ?? ""}`} className="fx-club-thread-link">
                          {o.label}
                        </Link>
                      </span>
                    ))}
                  </p>
                ) : null}
                {poll.isClosed || !ballot ? (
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
                ) : (
                  <Ballot
                    // A vote cast on another screen arrives as a new `myVote`: the ballot starts again from it.
                    key={(poll.myVote ?? []).join()}
                    poll={poll}
                    ballot={ballot}
                    pending={pending}
                    onCast={(ranks) => vote.fire({ readId, pollId: poll.id, ranks })}
                  />
                )}
                {total > 0 ? (
                  <ChartFrame
                    draw={pollChart(
                      poll.id,
                      poll.options.map((o) => ({ label: o.label, votes: poll.tallies[o.id] ?? 0 })),
                      poll.isClosed,
                    )}
                  />
                ) : null}
                <Outcome poll={poll} />
                {poll.isClosed ? (
                  <Winner poll={poll} clubId={leads && member ? readId : undefined} />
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
