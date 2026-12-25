// The strip under the page of a release on its writer's page. At the end of a chapter it offers the writer: follow, membership, the finished
// book, and the writers they recommend. Its row is always there, so showing it never moves the text.
import { useFollow } from "@foxing/client";
import { personName } from "@foxing/client/read-words";
import type { AfterChapter } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { useState } from "react";

export function ChapterEnd({
  after,
  show,
  loginHref,
}: {
  after: AfterChapter;
  show: boolean;
  /** Sign-in with the way back to this page; null for a signed-in reader. */
  loginHref: string | null;
}) {
  const { writer, recommends } = after;
  const [following, setFollowing] = useState(after.isFollowing);
  const { run, pending, error } = useFollow();
  const page = `/writers/${writer.username}`;
  const name = personName(writer);

  return (
    <aside
      className="cap-cluster fx-chapter-end"
      data-gap="4"
      data-shown={show}
      aria-label="From the writer"
    >
      {following ? (
        <Link to={page}>{name}</Link>
      ) : !loginHref ? (
        <button
          type="button"
          className="cap-btn"
          data-size="sm"
          disabled={pending}
          onClick={() =>
            void run({ userId: writer.id, on: true }).then((done) => done && setFollowing(true))
          }
        >
          Follow {name}
        </button>
      ) : (
        <Link to={loginHref}>Sign in to follow {name}</Link>
      )}
      {after.hasMembership && !after.isMember ? <Link to={page}>Become a member</Link> : null}
      {after.canBuy ? <Link to={page}>Buy the book</Link> : null}
      {recommends.length > 0 ? (
        <span>
          Recommends{" "}
          {recommends.slice(0, 2).map((r, i) => (
            <span key={r.id}>
              {i > 0 ? ", " : ""}
              <Link to={`/writers/${r.username}`}>{personName(r)}</Link>
            </span>
          ))}
        </span>
      ) : null}
      {error ? <span role="alert">{error}</span> : null}
    </aside>
  );
}
