import { personName } from "@foxing/client/read-words";
import { yearText } from "@foxing/client";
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
  author: string;
  coverUrl: string | null;
  publicationYear: number | null;
  hours: number;
};

const WAYS = [
  ["/books", "Everything"],
  ["#books", "Free classics"],
  ["/clubs", "Clubs"],
  ["/writers", "Writers"],
] as const;

/** The top of Discover: the search, the four ways in, and what is starting, short, or new. */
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
        <nav aria-label="What to look for" className="cap-cluster" data-gap="3">
          {WAYS.map(([href, label]) => (
            <a
              key={label}
              href={href}
              className="cap-chip"
              aria-current={label === "Everything"}
            >
              {label}
            </a>
          ))}
        </nav>
      </div>

      {reads.length > 0 ? (
        <section className="cap-stack" data-gap="4">
          <h2 className="fx-head" data-size="block">
            Clubs starting soon
          </h2>
          <ul className="fx-discover-reads">
            {reads.map((r) => (
              <li key={r.id} className="fx-block fx-ink fx-discover-read">
                <CoverImage
                  src={r.coverUrl ?? r.book?.coverUrl ?? null}
                  alt=""
                  fallbackLabel={r.book?.title ?? r.title}
                  sizes="120px"
                />
                <div className="cap-stack" data-gap="3">
                  <h3 className="fx-head">{r.title}</h3>
                  <p>
                    {r.opensOn ? (
                      <>
                        Starts <Time at={Date.parse(r.opensOn)} format="date" />
                        .{" "}
                      </>
                    ) : null}
                    {r.seatsTaken} {r.seatsTaken === 1 ? "reader" : "readers"}.
                  </p>
                  <Button to={readPath(r)} variant="secondary">
                    {r.price ? "See the club" : "Join free"}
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
            {short.map((b) => (
              <li key={b.slug}>
                <Link to={bookHref(b.slug)} className="cap-stack" data-gap="2">
                  <CoverImage
                    src={b.coverUrl}
                    alt={`${b.title} by ${b.author}${b.publicationYear ? `, ${yearText(b.publicationYear)}` : ""}`}
                    fallbackLabel={b.title}
                    sizes="(min-width: 64rem) 200px, 30vw"
                  />
                  <span className="fx-small-dim">
                    {b.hours} {b.hours === 1 ? "hour" : "hours"}
                  </span>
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
              <Link
                key={r.book.id}
                to={`/writers/${r.writer.username}`}
                className="fx-row"
              >
                <CoverImage
                  src={r.book.coverUrl}
                  alt=""
                  fallbackLabel={r.book.title}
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

      <div className="fx-block fx-discover-own" data-tone="quiet">
        <p>Not here? Bring your own ebook. It stays private to you.</p>
        <Button to="/library" variant="secondary">
          Add
        </Button>
      </div>
    </>
  );
}
