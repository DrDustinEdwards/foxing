// The Books panel of Capsomer's site header, and the same links as groups for the phone's sheet.
import { linkOpen } from "@foxing/client/not-open";
import type { GenreSlug } from "@foxing/types";
import type { HeaderGroup } from "capsomer/react/site-header";
import { Link } from "capsomer/react/link";

const FIND_NEXT = {
  href: "/find-next-book",
  label: "Find your next book",
  note: "Picked from your shelf",
};
const BROWSE = [
  { href: "/books", label: "All books", note: "Every classic, free to read" },
  { href: "/awards", label: "Award winners", note: "Nobel, Pulitzer, and Newbery" },
  { href: "/picks", label: "Book club picks", note: "Oprah, Reese, and Jenna" },
  { href: "/book-of-the-month", label: "Book of the Month", note: "One book, read together" },
  { href: "/own-books", label: "Where to get books", note: "Shops, Kindle, and libraries" },
].filter((l) => linkOpen(l.href));
/** The addresses that light the Books section. */
export const BOOKS_PATHS = [FIND_NEXT.href, ...BROWSE.map((l) => l.href), "/writers"];

/** The eight genres readers ask for first, by the catalog's slugs and names; the rest are filters on the Books page. */
const FIRST_GENRES: [GenreSlug, string][] = [
  ["literary-fiction", "Literary fiction"],
  ["romance", "Romance"],
  ["mystery", "Mystery"],
  ["fantasy", "Fantasy"],
  ["historical-fiction", "Historical fiction"],
  ["science-fiction", "Science fiction"],
  ["horror", "Horror"],
  ["poetry", "Poetry"],
];
const GENRE_LINKS = FIRST_GENRES.map(([slug, label]) => ({
  href: `/books?subject=${slug}`,
  label,
}));

/** How long a book runs, in the reader's words; the Books page keeps the word counts. */
const LENGTHS = [
  ["short", "A weekend"],
  ["medium", "A few weeks"],
  ["long", "A long one"],
].map(([slug, label]) => ({ href: `/books?length=${slug}`, label }));

/** The one cover in the panel. */
const FIRST_BOOK = {
  slug: "pride-and-prejudice-austen",
  title: "Pride and Prejudice",
  author: "Jane Austen",
};
const FIRST_BOOK_COVER = `/media/covers/art/${FIRST_BOOK.slug}.jpg`;
/** The cover in the sizes the site keeps (lib/images.ts): the menu shows it 120 px wide. */
const coverSizes = (format: "avif" | "webp") =>
  [130, 260].map((w) => `${FIRST_BOOK_COVER}.${format}?w=${w} ${w}w`).join(", ");

/** Finding your next book needs your shelf, so it shows signed in. */
const browse = (signedIn: boolean) => (signedIn ? [FIND_NEXT, ...BROWSE] : BROWSE);

/** The phone's sheet lists the ways to find a book; genres are a tap away on the Books page. */
export function booksGroups(signedIn: boolean): HeaderGroup[] {
  return [{ label: "Find", links: browse(signedIn).map(({ href, label }) => ({ href, label })) }];
}

export function BooksPanel({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="fx-panel fx-panel-books">
      <div>
        <div className="cap-site-header-panel-label">Find</div>
        <ul className="cap-site-header-panel-list">
          {browse(signedIn).map((item) => (
            <li key={item.href}>
              <Link to={item.href}>
                <strong>{item.label}</strong>
                <span>{item.note}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <div className="cap-site-header-panel-label">Genres</div>
        <ul className="fx-panel-chips">
          {GENRE_LINKS.map((g) => (
            <li key={g.href}>
              <Link to={g.href} className="fx-tag">
                {g.label}
              </Link>
            </li>
          ))}
          <li>
            <Link to="/books" className="fx-tag">
              All genres
            </Link>
          </li>
        </ul>
        <div className="cap-site-header-panel-label">How long</div>
        <ul className="fx-panel-chips">
          {LENGTHS.map((l) => (
            <li key={l.href}>
              <Link to={l.href} className="fx-tag">
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <Link to={`/books/${FIRST_BOOK.slug}`} className="fx-panel-book">
        <picture className="cover-img">
          <source type="image/avif" srcSet={coverSizes("avif")} sizes="120px" />
          <img
            src={`${FIRST_BOOK_COVER}.webp?w=130`}
            srcSet={coverSizes("webp")}
            sizes="120px"
            width="120"
            height="180"
            alt=""
            loading="lazy"
            decoding="async"
          />
        </picture>
        <span>
          <strong className="fx-book-title">{FIRST_BOOK.title}</strong>
          <span>{FIRST_BOOK.author}</span>
        </span>
      </Link>
    </div>
  );
}
