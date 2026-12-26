// "More books": books Foxing does not carry, found on Open Library for the search just made. The list is asked for once the page
// is up, so Foxing's own results never wait on it, and a book is put on a shelf without leaving the list.
import { useElsewhere, useShelveElsewhere } from "@foxing/client";
import { SHELF_LABELS } from "@foxing/types";
import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { Link } from "capsomer/react/link";
import { NativeSelect } from "capsomer/react/select-native";
import { useState } from "react";
import { useRouteLoaderData } from "react-router";
import { BookFace, BookGrid } from "~/components/book-card";
import { bookHref } from "~/lib/book-href";
import type { loader as RootLoader } from "~/root";
import { EmptyState, FormError, Status } from "../ui";

/** The shelves a book is added to from a search; the rest are set on the book's own page. */
const SHELVES = ["want", "reading", "finished"] as const;

/** One function for every render, so React calls it when the link appears and not again each time the list renders. */
const takeFocus = (link: HTMLAnchorElement | null) => link?.focus();

/** `nothing`: Foxing's own search found no book or author, so this section says so when it finds none either. */
export function MoreBooks({ q, nothing }: { q: string; nothing: boolean }) {
  const signedIn = !!useRouteLoaderData<typeof RootLoader>("root")?.navUser;
  const found = useElsewhere(q);
  // The books added from this list, each with the address of its page: the list stays, so several can be added in a row.
  const [added, setAdded] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState("");
  const shelve = useShelveElsewhere((key, slug) => setAdded((had) => ({ ...had, [key]: slug })));

  if (found.isPending)
    return (
      <p role="status" className="fx-ui-dim">
        Looking for more books...
      </p>
    );
  if (!found.data?.length)
    return nothing ? <EmptyState title={`Nothing found for \u201c${q}\u201d`} /> : null;

  // An ISBN of another edition of a book Foxing has: Open Library names the book, and the card leads to Foxing's own.
  const ours = found.data.every((book) => book.slug);
  return (
    <section aria-labelledby="results-more" className="cap-stack" data-gap="5">
      <h2 id="results-more" className="group-label">
        {ours ? "On Foxing" : "More books"}
      </h2>
      {ours ? null : (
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
      )}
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
            {book.slug ? (
              <Link to={bookHref(book.slug)} className="link">
                See it on Foxing
              </Link>
            ) : added[book.key] ? (
              // The focus was on the select this link replaces, so it moves here and the reader keeps their place.
              <Link
                to={bookHref(added[book.key])}
                className="link"
                ref={adding === book.key ? takeFocus : undefined}
              >
                On your shelf
              </Link>
            ) : signedIn ? (
              <>
                {/* Never disabled or taken away while a book is added, which would drop the focus. */}
                <NativeSelect
                  aria-label={`Add ${book.title} to my shelf`}
                  value=""
                  onChange={(e) => {
                    if (shelve.pending) return;
                    setAdding(book.key);
                    shelve.fire({
                      key: book.key,
                      status: e.target.value as (typeof SHELVES)[number],
                      isbn13: book.isbn13,
                    });
                  }}
                  options={[
                    { value: "", label: "Add to my shelf", disabled: true },
                    ...SHELVES.map((value) => ({ value, label: SHELF_LABELS[value] })),
                  ]}
                />
                <Status>{shelve.pending && adding === book.key ? "Adding..." : null}</Status>
              </>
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
