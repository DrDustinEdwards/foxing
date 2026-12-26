// "More books": books Foxing does not carry, found on Open Library for the search just made. The list is asked for once the page
// is up, so Foxing's own results never wait on it, and one tap shelves a book and opens its page here.
import { useElsewhere, useShelveElsewhere } from "@foxing/client";
import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { Link } from "capsomer/react/link";
import { useState } from "react";
import { useNavigate, useRouteLoaderData } from "react-router";
import { BookFace, BookGrid } from "~/components/book-card";
import { bookHref } from "~/lib/book-href";
import type { loader as RootLoader } from "~/root";
import { FormError } from "../ui";

export function MoreBooks({ q }: { q: string }) {
  const signedIn = !!useRouteLoaderData<typeof RootLoader>("root")?.navUser;
  const navigate = useNavigate();
  const found = useElsewhere(q);
  const shelve = useShelveElsewhere((slug) => void navigate(bookHref(slug)));
  const [adding, setAdding] = useState("");

  if (found.isPending)
    return (
      <p role="status" className="fx-ui-dim">
        Looking for more books...
      </p>
    );
  if (!found.data?.length) return null;

  return (
    <section aria-labelledby="results-more" className="cap-stack" data-gap="5">
      <h2 id="results-more" className="group-label">
        More books
      </h2>
      <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
        Foxing does not carry these, so read them where you have them. On your shelf, your notes,
        your diary, and your book clubs can follow them here.
        {signedIn ? null : (
          <>
            {" "}
            <Link to={SIGN_IN_PATH} className="link">
              Sign in
            </Link>{" "}
            to add one.
          </>
        )}
      </p>
      <BookGrid>
        {found.data.map((book) => (
          <BookFace
            key={book.key}
            book={{
              title: book.title,
              author: book.author,
              publicationYear: book.year,
              coverUrl: book.coverId ? `/api/v1/search/elsewhere/cover/${book.coverId}` : null,
            }}
          >
            {signedIn ? (
              <button
                type="button"
                className="cap-btn"
                data-size="sm"
                disabled={shelve.pending}
                aria-label={`Add ${book.title} to my shelf`}
                onClick={() => {
                  setAdding(book.key);
                  shelve.fire({ key: book.key });
                }}
              >
                {shelve.pending && adding === book.key ? "Adding..." : "Add to my shelf"}
              </button>
            ) : null}
          </BookFace>
        ))}
      </BookGrid>
      <FormError error={shelve.error} />
      <p className="fx-small-dim">
        Book details and covers from{" "}
        <a href="https://openlibrary.org" className="link" rel="noopener">
          Open Library
        </a>
        .
      </p>
    </section>
  );
}
