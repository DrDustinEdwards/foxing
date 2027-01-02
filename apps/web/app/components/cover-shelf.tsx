import type { CSSProperties, ReactNode } from "react";
import { Link } from "capsomer/react/link";
import { CoverImage } from "~/components/cover-image";
import { Button } from "~/components/ui";
import { bookHref } from "~/lib/book-href";
import "~/styles/books.css";

/** The covers a shelf shows: one row on a wide screen. */
const SHELF = 6;

export type ShelfBook = {
  slug: string;
  title: string;
  author: string;
  coverUrl: string | null;
  /** The year it won or was picked, shown where a short shelf has the room. */
  year?: number | null;
};

/**
 * The newest books of a list for its row, each once, named one by one: this is public page data, and a book's card holds more than
 * the row shows. A row shows six different books where the list has them: first one by each author that no row above has shown
 * (`shown`), then its other unseen books, and a seen one only to fill the row; a book with a cover comes before one without.
 */
export function shelfBooks(books: ShelfBook[], shown = new Set<string>()): ShelfBook[] {
  const each = [...new Map(books.map((b) => [b.slug, b])).values()];
  const all = [...each.filter((b) => b.coverUrl), ...each.filter((b) => !b.coverUrl)];
  const authors = new Set<string>();
  const fresh = all.filter(
    (b) => !shown.has(b.slug) && !authors.has(b.author) && authors.add(b.author),
  );
  // A book a row above showed comes back only when the list has nothing else to fill the row.
  const row = [...new Set([...fresh, ...all.filter((b) => !shown.has(b.slug)), ...all])].slice(
    0,
    SHELF,
  );
  for (const b of row) shown.add(b.slug);
  return row.map(({ slug, title, author, coverUrl, year }) => ({
    slug,
    title,
    author,
    coverUrl,
    year,
  }));
}

/** The way down a long page of shelves: each shelf's name, a tap away. */
export function ShelfNav({ shelves }: { shelves: { slug: string; name: string }[] }) {
  return (
    <nav aria-label="On this page" className="cap-cluster fx-discover-ways" data-gap="3">
      {shelves.map((s) => (
        <a key={s.slug} href={`#${s.slug}`} className="cap-chip">
          {s.name}
        </a>
      ))}
    </nav>
  );
}

/** A named row of covers with the way to the whole list: a prize's winners, a club's picks. */
export function CoverShelf({
  id,
  to,
  name,
  note,
  count,
  books,
  first,
}: {
  id: string;
  to: string;
  name: string;
  note?: ReactNode;
  count: number;
  books: ShelfBook[];
  /** The page's first shelf loads its covers at once. */
  first: boolean;
}) {
  const boxes = books.length <= 3;
  // What the stylesheet gives a cover (books.css): a box's small one, or a share of the row on a wide screen and the swipe row's 150 px.
  const sizes = boxes
    ? "(min-width: 40rem) 112px, 22vw"
    : `(min-width: 64rem) ${Math.round(100 / books.length) - 2}vw, 150px`;
  return (
    <section id={id} className="cap-stack fx-shelf" data-gap="4">
      <div className="cap-spread fx-shelf-head" data-align="end">
        <div>
          <h2 className="fx-head" data-size="block">
            <Link to={to}>{name}</Link>
          </h2>
          {note ? <p className="fx-small-dim">{note}</p> : null}
        </div>
        {count > books.length ? (
          <Button to={to} variant="secondary">
            See all {count}
          </Button>
        ) : null}
      </div>
      <ul
        className="fx-discover-short"
        // A shelf with few books still fills its row: its covers widen, and three or fewer become boxes.
        data-boxes={boxes || undefined}
        style={books.length < SHELF ? ({ "--fx-shelf": books.length } as CSSProperties) : undefined}
      >
        {books.map((b, i) => (
          <li key={b.slug}>
            <Link to={bookHref(b.slug)} className="cap-stack" data-gap="2">
              <CoverImage
                src={b.coverUrl}
                use={boxes ? "coverThumb" : undefined}
                priority={first && i === 0}
                eager={first}
                alt=""
                fallbackLabel={b.title}
                sizes={sizes}
              />
              <strong>{b.title}</strong>
              <span className="fx-small-dim">{b.author}</span>
              {boxes && b.year ? <span className="fx-shelf-year">{b.year}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
