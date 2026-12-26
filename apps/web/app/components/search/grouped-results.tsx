import { formatCount, plural } from "@drdustinedwards/site-helpers/text";
import type { SearchPage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { BookCard, type BookCardData, BookGrid } from "~/components/book-card";
import { EmptyState } from "~/components/ui";

type AuthorResult = SearchPage["authors"][number];

export function GroupedResults({
  q,
  books,
  bookTotal,
  fuzzy,
  authors,
}: {
  q: string;
  books: BookCardData[];
  bookTotal: number;
  fuzzy: boolean;
  authors: AuthorResult[];
}) {
  const nothing = books.length === 0 && authors.length === 0;

  return (
    <div className="cap-stack" data-gap="6">
      <p role="status" className="fx-ui-dim">
        {fuzzy ? (
          <>
            No exact match for{" "}
            <span className="cap-text" data-tone="muted">
              &ldquo;{q}&rdquo;
            </span>
            . Showing the closest results.
          </>
        ) : nothing ? (
          <span className="cap-sr-only">Nothing found for &ldquo;{q}&rdquo;.</span>
        ) : (
          <>
            {plural(bookTotal, "book", undefined, { grouped: true })}
            {authors.length ? ` and ${plural(authors.length, "author")}` : ""} for{" "}
            <span className="cap-text" data-tone="muted">
              &ldquo;{q}&rdquo;
            </span>
            .
          </>
        )}
      </p>

      {nothing ? (
        <EmptyState title={`Nothing found for \u201c${q}\u201d`}>
          <p className="cap-text" data-face="ui">
            Have it as a file?{" "}
            <Link to="/own-books" className="link">
              Add your own book
            </Link>
            .
          </p>
        </EmptyState>
      ) : null}

      {nothing ? null : (
        <div className="cap-stack" data-gap="7">
          {authors.length > 0 ? (
            <section aria-labelledby="results-authors" className="cap-stack" data-gap="5">
              <h2 id="results-authors" className="group-label">
                Authors · {authors.length}
              </h2>
              <ul className="fx-grouped-results-grid">
                {authors.map((a) => (
                  <li key={a.slug}>
                    <Link to={`/authors/${a.slug}`} className="fx-between fx-result-row">
                      <span className="cap-clamp fx-grouped-results-title" data-lines="1">
                        {a.name}
                      </span>
                      <span className="cap-keep fx-small-dim">
                        {plural(a.bookCount, "book", undefined, { grouped: true })}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {books.length > 0 ? (
            <section aria-labelledby="results-books" className="cap-stack" data-gap="5">
              <h2 id="results-books" className="group-label">
                Books · {formatCount(bookTotal)}
              </h2>
              <BookGrid>
                {books.map((b) => (
                  <BookCard key={b.slug} book={b} />
                ))}
              </BookGrid>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
