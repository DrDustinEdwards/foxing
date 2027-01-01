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

/** The newest books of a list, each once, named one by one: this is public page data, and a book's card holds more than the row shows. */
export const shelfBooks = (books: ShelfBook[]): ShelfBook[] =>
  [...new Map(books.map((b) => [b.slug, b])).values()]
    .slice(0, SHELF)
    .map(({ slug, title, author, coverUrl, year }) => ({ slug, title, author, coverUrl, year }));

/** A named row of covers with the way to the whole list: a prize's winners, a club's picks. */
export function CoverShelf({
  to,
  name,
  note,
  count,
  books,
  first,
}: {
  to: string;
  name: string;
  note: ReactNode;
  count: number;
  books: ShelfBook[];
  /** The page's first shelf loads its covers at once. */
  first: boolean;
}) {
  const boxes = books.length <= 3;
  return (
    <section className="cap-stack" data-gap="4">
      <div className="cap-spread fx-shelf-head" data-align="end">
        <div>
          <h2 className="fx-head" data-size="block">
            <Link to={to}>{name}</Link>
          </h2>
          <p className="fx-small-dim">{note}</p>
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
                priority={first && i === 0}
                eager={first}
                alt=""
                fallbackLabel={b.title}
                sizes="(min-width: 64rem) 220px, 150px"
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
