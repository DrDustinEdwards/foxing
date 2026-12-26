// Classics the catalog does not hold, from Project Gutenberg's list: one press fetches the book into the reader's own library,
// where it is private to them like any book they add.
import { useAddClassic } from "@foxing/client/uploads";
import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import type { SearchPage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { useState } from "react";
import { useNavigate, useRouteLoaderData } from "react-router";
import type { loader as RootLoader } from "~/root";
import { FormError } from "../ui";

export function Classics({ classics }: { classics: SearchPage["classics"] }) {
  const signedIn = !!useRouteLoaderData<typeof RootLoader>("root")?.navUser;
  const navigate = useNavigate();
  const add = useAddClassic(() => void navigate("/library"));
  // The mirror can take some seconds to send a long book.
  const [adding, setAdding] = useState<number | null>(null);
  if (classics.length === 0) return null;

  return (
    <section aria-labelledby="results-classics" className="cap-stack" data-gap="5">
      <h2 id="results-classics" className="group-label">
        Free classics from Project Gutenberg
      </h2>
      <p className="fx-small-dim">
        Not in the Foxing catalog, and free to read. Add one and it goes in your library, private to
        you.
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
      <ul className="fx-grouped-results-grid">
        {classics.map((book) => (
          <li key={book.id} className="fx-between fx-result-row">
            <div>
              <span className="cap-clamp fx-grouped-results-title" data-lines="2">
                {book.title}
              </span>
              <span className="fx-small-dim">{book.author}</span>
            </div>
            {signedIn ? (
              <button
                type="button"
                className="cap-btn cap-keep"
                data-size="sm"
                disabled={add.pending}
                onClick={() => {
                  setAdding(book.id);
                  add.fire({ id: book.id });
                }}
              >
                {add.pending && adding === book.id ? "Adding..." : "Add to my library"}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <FormError error={add.error} />
    </section>
  );
}
