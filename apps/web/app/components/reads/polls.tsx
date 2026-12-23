// A read's or a book club's polls: every seat votes, in secret; the people leading make and close them, and in a book club any
// member starts one and closes their own. A closed poll says how it came out, and in a club its winning book starts the next read.
import { useClosePoll, useVotePoll } from "@foxing/client";
import { useStartClubRead } from "@foxing/client/book-clubs";
import { plural } from "@drdustinedwards/site-helpers/text";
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

/** A poll's own words for how it is voted on and when it ends. */
function pollLine(poll: ReadPoll): string {
  const how =
    poll.pollType === "irv"
      ? "Ranked choice"
      : poll.maxChoices
        ? `Pick up to ${poll.maxChoices}`
        : "One choice each";
  return `${how} · ${plural(poll.voteCount, "vote")} · votes are secret`;
}

/** The ballot of a ranked or pick-several poll: choose in order, then cast. A ranked ballot may stop short of ranking everything. */
function Ballot({
  poll,
  pending,
  onCast,
}: {
  poll: ReadPoll;
  pending: boolean;
  onCast: (ranks: string[]) => void;
}) {
  const [picked, setPicked] = useState<string[]>(poll.myVote ?? []);
  const ranked = poll.pollType === "irv";
  const most = ranked ? poll.options.length : (poll.maxChoices ?? 1);
  const toggle = (id: string) =>
    setPicked((list) =>
      list.includes(id) ? list.filter((x) => x !== id) : list.length < most ? [...list, id] : list,
    );
  return (
    <div className="cap-stack" data-gap="3">
      <p className="cap-text" data-size="small" data-tone="muted">
        {ranked
          ? "Press the choices in the order you want them, best first. Press one again to take it out."
          : `Choose up to ${most}.`}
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
                onClick={() => toggle(o.id)}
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
  const result = poll.result;
  if (!result) return null;
  const name = (id: string | null) => poll.options.find((o) => o.id === id)?.label ?? "";
  const last = result.rounds.at(-1)?.counts ?? {};
  const top = Math.max(0, ...Object.values(last));
  const tied = Object.keys(last).filter((id) => last[id] === top);
  return (
    <div className="cap-stack" data-gap="2">
      <p className="cap-text" data-weight="strong" data-face="ui">
        {result.winnerId === null
          ? "Nobody voted."
          : result.isTie
            ? `A tie: ${tied.map(name).join(" and ")}.`
            : `${name(result.winnerId)} won.`}
      </p>
      {poll.pollType === "irv" && result.rounds.length > 1 ? (
        <ol className="cap-stack" data-gap="1">
          {result.rounds.map((round, i) => (
            <li
              key={round.eliminatedId ?? "last"}
              className="cap-text"
              data-size="small"
              data-tone="muted"
            >
              Round {i + 1}:{" "}
              {Object.entries(round.counts)
                .map(([id, n]) => `${name(id)} ${n}`)
                .join(", ")}
              .{round.eliminatedId ? ` ${name(round.eliminatedId)} is out.` : ""}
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
  const result = poll.result;
  if (poll.started)
    return (
      <p className="cap-text" data-face="ui">
        The club is reading it:{" "}
        <Link to={`/reads/${poll.started.slug ?? ""}`} className="fx-club-thread-link">
          {poll.started.title}
        </Link>
      </p>
    );
  if (!result?.winnerId || !clubId) return null;
  const last = result.rounds.at(-1)?.counts ?? {};
  const top = Math.max(0, ...Object.values(last));
  // On a tie the leaders choose among the leaders of the vote.
  const winners = poll.options.filter((o) =>
    result.isTie ? last[o.id] === top : o.id === result.winnerId,
  );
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
                {poll.isClosed || !(poll.pollType === "irv" || poll.maxChoices) ? (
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
