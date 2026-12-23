import { useState } from "react";
import { useLeaveRead, useReadPeople } from "@foxing/client";
import { SEAT_ROLE } from "@foxing/client/lead";
import { personName } from "@foxing/client/read-words";
import type { ReadPeoplePage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { FormError, ShowMore } from "../ui";

/** Who is in a read or a book club, as everyone in it sees them: names, who leads, and the place of those who share theirs. `first` is the page the server sent. */
export function Members({
  readId,
  title,
  first,
}: {
  readId: string;
  title: string;
  first?: ReadPeoplePage;
}) {
  const list = useReadPeople(readId);
  const people = list.data?.pages.flatMap((p) => p.people) ?? first?.people ?? [];
  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="4">
        {title}
      </h2>
      {people.length === 0 ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {list.isError ? "The list did not load. Reload the page." : "Loading..."}
        </p>
      ) : (
        <ul className="cap-stack" data-gap="2">
          {people.map((p) => (
            <li key={p.userId} className="cap-text" data-size="small" data-face="ui">
              {p.profile ? (
                <Link to={`/u/${p.profile.username}`}>{personName(p.profile)}</Link>
              ) : (
                personName(null)
              )}
              {SEAT_ROLE[p.role] ? <span data-tone="dim"> · {SEAT_ROLE[p.role]}</span> : null}
              {p.progress && p.progress.of > 0 ? (
                <span data-tone="dim">
                  {" "}
                  · {p.progress.finished} of {p.progress.of}
                  {p.progress.stopped ? ", stopped reading" : ""}
                  {p.progress.again ? ", reading again" : ""}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <ShowMore list={list} />
    </section>
  );
}

/** Giving up a seat in a read or a place in a book club; the leader hands over or closes instead. */
export function Leave({
  readId,
  label,
  note,
  onLeft,
}: {
  readId: string;
  label: string;
  note?: string;
  onLeft: () => void;
}) {
  const leave = useLeaveRead();
  // Asked once more before going, with the choice of what happens to what they wrote.
  const [asking, setAsking] = useState(false);
  const [takeDown, setTakeDown] = useState(false);
  if (!asking)
    return (
      <button type="button" className="cap-btn" onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      <label className="cap-cluster" data-gap="3">
        <input type="checkbox" checked={takeDown} onChange={(e) => setTakeDown(e.target.checked)} />
        <span className="cap-text" data-size="small" data-face="ui">
          Take down what I wrote here as I go
        </span>
      </label>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {takeDown
          ? "Your posts will show as taken down, and the notes you shared here become yours alone."
          : "Your posts and shared notes stay for the others."}
      </p>
      <div className="cap-cluster" data-gap="3">
        <button
          type="button"
          className="cap-btn"
          disabled={leave.pending}
          onClick={() =>
            void leave.run({ readId, keepWriting: !takeDown }).then((left) => left && onLeft())
          }
        >
          {leave.pending ? "Leaving..." : label}
        </button>
        <button
          type="button"
          className="cap-btn"
          data-variant="quiet"
          onClick={() => setAsking(false)}
        >
          Stay
        </button>
      </div>
      {note ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {note}
        </p>
      ) : null}
      <FormError error={leave.error} />
    </div>
  );
}
