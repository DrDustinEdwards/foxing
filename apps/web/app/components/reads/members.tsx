import { useReadPeople } from "@foxing/client";
import { SEAT_ROLE } from "@foxing/client/lead";
import { personName } from "@foxing/client/read-words";
import type { ReadPeoplePage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { ShowMore } from "../ui";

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
