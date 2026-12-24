import { formatCount } from "@drdustinedwards/site-helpers/text";
import type { RecapPage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { bookHref } from "~/lib/book-href";
import "~/styles/stats.css";

export function YearNumbers({ recap }: { recap: RecapPage["recap"] }) {
  const stats = [
    { label: "books finished", value: formatCount(recap.booksFinished) },
    { label: "words read", value: formatCount(recap.totalWords) },
    { label: "distinct authors", value: formatCount(recap.distinctAuthors) },
    {
      label: "average rating",
      value: recap.averageRating != null ? recap.averageRating.toFixed(1) : "-",
    },
  ];
  return (
    <section className="fx-grid-2 fx-year-grid">
      {stats.map((s) => (
        <div key={s.label} className="cap-text cap-card" data-align="center">
          <p className="cap-title" data-size="2">
            {s.value}
          </p>
          <p className="fx-small-dim">{s.label}</p>
        </div>
      ))}
    </section>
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
            <span className="fx-year-label">
              {b.ratingHalf != null ? `${(b.ratingHalf / 2).toFixed(1)}★` : ""}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
