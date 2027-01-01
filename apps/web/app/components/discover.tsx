import { plural } from "@drdustinedwards/site-helpers/text";
import { personName, readingTime, startsOn } from "@foxing/client/read-words";
import type { ReadCard, WriterRelease } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { CoverImage } from "~/components/cover-image";
import { SearchBox } from "~/components/search-box";
import { Button } from "~/components/ui";
import { bookHref, readPath } from "~/lib/book-href";

export type ShortBook = {
  slug: string;
  title: string;
  coverUrl: string | null;
  minutes: number;
};

const WAYS = [
  ["#books", "Everything"],
  ["/awards", "Award winners"],
  ["/picks", "Book club picks"],
  ["/clubs", "Clubs"],
] as const;

/** The top of Discover: the search, the ways in, and what is starting, short, or new. */
export function Discover({
  reads,
  short,
  releases,
}: {
  reads: ReadCard[];
  short: ShortBook[];
  releases: WriterRelease[];
}) {
  return (
    <>
      <div className="cap-stack fx-discover-top" data-gap="4">
        <SearchBox />
        <nav aria-label="What to look for" className="cap-cluster fx-discover-ways" data-gap="3">
          {WAYS.map(([href, label]) => (
            <Link key={href} to={href} className="cap-chip">
              {label}
            </Link>
          ))}
        </nav>
      </div>

      {reads.length > 0 ? (
        <section className="cap-stack" data-gap="4">
          <h2 className="fx-head" data-size="block">
            Clubs starting soon
          </h2>
          <ul className="fx-discover-reads">
            {reads.map((r, i) => (
              <li key={r.id} className="fx-block fx-ink fx-cover-row">
                <CoverImage
                  src={r.coverUrl ?? r.book?.coverUrl ?? null}
                  priority={i === 0}
                  eager
                  alt=""
                  fallbackLabel={r.book?.title ?? r.title}
                  sizes="120px"
                />
                <div className="cap-stack" data-gap="3">
                  <h3 className="fx-head">{r.title}</h3>
                  <p>
                    {r.opensOn ? `${startsOn(r.opensOn)}. ` : ""}
                    {plural(r.seatsTaken, "reader")}.
                  </p>
                  <Button to={readPath(r)} variant="secondary">
                    See the club
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {short.length > 0 ? (
        <section className="cap-stack" data-gap="4">
          <h2 className="fx-head" data-size="block">
            Done in a weekend
          </h2>
          <ul className="fx-discover-short">
            {short.map((b, i) => (
              <li key={b.slug}>
                <Link to={bookHref(b.slug)} className="cap-stack" data-gap="2">
                  <CoverImage
                    src={b.coverUrl}
                    // The first row of covers on the page, unless a club starting soon sits above it.
                    priority={reads.length === 0 && i === 0}
                    eager={reads.length === 0}
                    alt=""
                    fallbackLabel={b.title}
                    sizes="(min-width: 64rem) 220px, 150px"
                  />
                  <strong>{b.title}</strong>
                  <span className="fx-small-dim">{readingTime(b.minutes).replace(/^a/, "A")}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {releases.length > 0 ? (
        <section className="cap-stack" data-gap="4">
          <h2 className="fx-head" data-size="block">
            New chapters from writers
          </h2>
          <div className="fx-rows">
            {releases.map((r) => (
              <Link key={r.book.id} to={`/writers/${r.writer.username}`} className="fx-row">
                <CoverImage
                  src={r.book.coverUrl}
                  alt=""
                  fallbackLabel={r.book.title}
                  use="coverThumb"
                  sizes="64px"
                />
                <span className="fx-row-main">
                  <strong>{r.book.title}</strong>
                  <small>{personName(r.writer)}</small>
                  <small>
                    Newest chapter <Time at={r.lastOpenedAt} format="date" />
                  </small>
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <div className="fx-block fx-aside" data-tone="quiet">
        <p>Not here? Bring your own ebook. It stays private to you.</p>
        <Button to="/library" variant="secondary">
          Add your ebook
        </Button>
      </div>
    </>
  );
}
