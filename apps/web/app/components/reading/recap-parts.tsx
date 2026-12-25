import { formatCount } from "@drdustinedwards/site-helpers/text";
import type { RecapPage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { bookHref } from "~/lib/book-href";
import { StatTiles } from "./reading-activity";
import "~/styles/stats.css";

export function YearNumbers({ recap }: { recap: RecapPage["recap"] }) {
  return (
    <StatTiles
      tiles={[
        ["books finished", formatCount(recap.booksFinished)],
        ["words read", formatCount(recap.totalWords)],
        ["distinct authors", formatCount(recap.distinctAuthors)],
        ["average rating", recap.averageRating != null ? recap.averageRating.toFixed(1) : "None"],
      ]}
    />
  );
}

export function TopBooks({ books }: { books: RecapPage["recap"]["topBooks"] }) {
  if (books.length === 0) return null;
  return (
    <section className="cap-stack">
      <h2 className="cap-title" data-size="3">
        Top books
      </h2>
      <ol className="cap-stack" data-gap="3">
        {books.map((b) => (
          <li key={b.bookId} className="fx-row fx-baseline-between">
            <Link to={bookHref(b.slug)} className="fx-year-link">
              {b.title}
            </Link>
            {b.ratingHalf != null ? (
              <span className="fx-year-label">
                <span aria-hidden="true">{(b.ratingHalf / 2).toFixed(1)}★</span>
                <span className="cap-sr-only">{(b.ratingHalf / 2).toFixed(1)} of 5</span>
              </span>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
