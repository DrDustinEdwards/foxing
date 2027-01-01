import { bookDate } from "@foxing/client/book-date";
import { Link } from "capsomer/react/link";
import { CoverImage } from "./cover-image";
import { bookHref } from "~/lib/book-href";

export type BookCardData = {
  slug: string;
  title: string;
  author: string;
  authorSlug?: string | null;
  coverUrl?: string | null;
  publicationYear?: number | null;
  yearLabel?: string | null;
};

/** Two rows of the most cards a row holds, so the second row is above the fold on a 1440 by 900 screen (web.dev: do not lazy-load the initial viewport). */
const EAGER_COVERS = 10;

/** A book as a card: its cover, title, author, and date, with `children` under them. */
export function BookFace({
  book,
  position,
  headingLevel = 3,
  clamp,
  children,
}: {
  book: Omit<BookCardData, "slug">;
  position?: number;
  headingLevel?: 2 | 3;
  /** Stop a long title at three lines. */
  clamp?: boolean;
  children?: React.ReactNode;
}) {
  const Title = headingLevel === 2 ? "h2" : "h3";
  const date = bookDate(book);
  return (
    <div className="cap-card fx-book" data-ratio="2/3">
      <CoverImage
        className="cap-card-media"
        src={book.coverUrl}
        // The title and the author are in the link's own words below.
        alt=""
        fallbackLabel={book.title}
        priority={position === 0}
        eager={position !== undefined && position < EAGER_COVERS}
        sizes="(min-width: 64rem) 200px, (min-width: 40rem) 30vw, 45vw"
      />
      <Title
        className={clamp ? "fx-book-title cap-clamp" : "fx-book-title"}
        data-lines={clamp ? "3" : undefined}
      >
        {book.title}
      </Title>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {book.author}
        {date ? (
          <span className="cap-text" data-tone="dim">
            {/* Held to the author, so no line starts with the dot. */}
            &nbsp;&middot; {date}
          </span>
        ) : null}
      </p>
      {children}
    </div>
  );
}

/** Capsomer's card as one destination: the link wraps the card's <div> (an <article> there leaves the link with no name). */
export function BookCard({
  book,
  className,
  ...face
}: {
  book: BookCardData;
  className?: string;
  position?: number;
  headingLevel?: 2 | 3;
  clamp?: boolean;
}) {
  return (
    <Link to={bookHref(book.slug)} className={className}>
      <BookFace book={book} {...face} />
    </Link>
  );
}

/** `six` for a list of six books: two, three, or six to a row, so no row is short. */
export function BookGrid({ six, children }: { six?: boolean; children: React.ReactNode }) {
  return (
    <div className="fx-book-grid" data-six={six}>
      {children}
    </div>
  );
}
