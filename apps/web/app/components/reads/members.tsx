import { useLeaveRead, useReadPeople, useUpdateSeat } from "@foxing/client";
import { SEAT_ROLE } from "@foxing/client/lead";
import { personName } from "@foxing/client/read-words";
import type { GroupBell, ReadPeoplePage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { NativeSelect } from "capsomer/react/select-native";
import { FormError, ShowMore } from "../ui";

/** Who is in a read or a book club, as everyone in it sees them: names, and who leads. `first` is the page the server sent. */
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
            </li>
          ))}
        </ul>
      )}
      <ShowMore list={list} />
    </section>
  );
}

const BELL: { value: GroupBell; label: string }[] = [
  { value: "all", label: "Everything" },
  { value: "replies", label: "Only replies to me" },
  { value: "off", label: "Nothing" },
];

/** The bell: what this read or club may tell the reader about. News of their own seat and money always comes. */
export function Bell({ readId, notify }: { readId: string; notify: GroupBell }) {
  const seat = useUpdateSeat();
  return (
    <div className="cap-field">
      <label htmlFor="bell" className="cap-text" data-size="small" data-face="ui">
        Notify me about
      </label>
      <NativeSelect
        id="bell"
        size="sm"
        defaultValue={notify}
        disabled={seat.pending}
        options={BELL}
        onChange={(e) => void seat.run({ readId, notify: e.target.value as GroupBell })}
      />
      <FormError error={seat.error} />
    </div>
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
  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      <button
        type="button"
        className="cap-btn"
        disabled={leave.pending}
        onClick={() => void leave.run({ readId }).then((left) => left && onLeft())}
      >
        {label}
      </button>
      {note ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {note}
        </p>
      ) : null}
      <FormError error={leave.error} />
    </div>
  );
}
