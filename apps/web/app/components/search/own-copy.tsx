// "I'm reading my own copy": a book the reader has on a Kindle, in a library app or on paper goes on their shelf by title and
// author, so their notes, their diary and a group read can follow it. Foxing holds no text for it. The way in for a book that
// "More books" (more-books.tsx) does not list.
import { useKeepOwnCopy } from "@foxing/client";
import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { Link } from "capsomer/react/link";
import { useState } from "react";
import { useNavigate, useRouteLoaderData } from "react-router";
import type { loader as RootLoader } from "~/root";
import { Field, INPUT } from "../form-fields";
import { FormError } from "../ui";

export function OwnCopy({ title: asked }: { title: string }) {
  const signedIn = !!useRouteLoaderData<typeof RootLoader>("root")?.navUser;
  const navigate = useNavigate();
  const keep = useKeepOwnCopy(() => void navigate("/library"));
  const [title, setTitle] = useState(asked);
  const [author, setAuthor] = useState("");

  return (
    <details className="cap-stack" data-gap="3">
      <summary className="link">Still can't find it? Add it by its title and author.</summary>
      <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
        A book you are reading on a Kindle, in a library app, or on paper goes on your shelf, and
        your notes, your diary, and your book clubs can follow it here.{" "}
        <Link to="/own-books" className="link">
          Have it as a file instead?
        </Link>
      </p>
      {signedIn ? (
        <form
          className="cap-stack"
          data-gap="3"
          data-align="start"
          onSubmit={(e) => {
            e.preventDefault();
            keep.fire({ title: title.trim(), author: author.trim(), status: "reading" });
          }}
        >
          <Field id="ownTitle" label="Book title">
            <input
              id="ownTitle"
              className={INPUT}
              required
              maxLength={300}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field id="ownAuthor" label="Author">
            <input
              id="ownAuthor"
              className={INPUT}
              required
              maxLength={200}
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
            />
          </Field>
          <button type="submit" className="cap-btn" disabled={keep.pending}>
            {keep.pending ? "Adding..." : "Add to my shelf"}
          </button>
          <FormError error={keep.error} />
        </form>
      ) : (
        <p className="cap-text" data-face="ui">
          <Link to={SIGN_IN_PATH} className="link">
            Sign in
          </Link>{" "}
          to put it on your shelf.
        </p>
      )}
    </details>
  );
}
