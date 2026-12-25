import { useReleases } from "@foxing/client";
import { count } from "@foxing/client/read-words";
import { releasesDomain } from "@foxing/core";
import { Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState } from "~/components/ui";
import { requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import { readPath } from "~/lib/book-href";
import type { Route } from "./+types/write";
import { requireOpen } from "~/lib/open.server";

export async function loader({ context, request }: Route.LoaderArgs) {
  requireOpen("write");
  const { db, user } = await requireProfile(context, request);
  return { releases: await releasesDomain.listReleases(db, user.id) };
}

export function meta() {
  return noindexPageMeta("Your books | Foxing");
}

export default function Write({ loaderData }: Route.ComponentProps) {
  const releases = useReleases(loaderData.releases).data;

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="5">
          <h1 className="fx-head" data-size="poster">
            Just write the foxing chapter.
          </h1>
          <div className="cap-cluster" data-gap="3">
            <Link to="/write/new" className="cap-btn" data-variant="primary">
              Start a book
            </Link>
            <Link to="/write/page" className="cap-btn">
              Your page
            </Link>
          </div>
        </div>

        {releases.length === 0 ? (
          <EmptyState title="Nothing here yet">
            <p>
              Bring your own book and share it a chapter at a time, on your page or in a read you
              lead. It stays yours: publish it anywhere else whenever you like.
            </p>
          </EmptyState>
        ) : (
          <ul className="cap-stack" data-gap="3">
            {releases.map((r) => (
              <li key={r.book.id} className="fx-block cap-stack" data-gap="3">
                <h2 className="fx-head" data-size="block">
                  <Link to={`/write/${r.book.id}`}>{r.book.title}</Link>
                  {r.withdrawnAt ? <span className="badge ml-2">Withdrawn</span> : null}
                </h2>
                <progress
                  className="fx-progress"
                  value={r.chaptersReady}
                  max={Math.max(1, r.chapterCount)}
                  aria-hidden
                />
                <p className="fx-small-dim">
                  {r.chaptersReady} of {count(r.chapterCount, "chapter")} ready
                </p>
                {r.reads.length > 0 ? (
                  <p className="cap-cluster" data-gap="3">
                    {r.reads.map((read) => (
                      <Link key={read.id} to={readPath(read)} className="link">
                        {read.title}
                      </Link>
                    ))}
                  </p>
                ) : null}
                {r.withdrawnAt ? null : (
                  <Link
                    to={`/write/${r.book.id}`}
                    className="cap-btn fx-wide"
                    data-variant="primary"
                  >
                    Keep writing
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
