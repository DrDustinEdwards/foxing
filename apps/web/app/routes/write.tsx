import { useReleases } from "@foxing/client";
import { count } from "@foxing/client/read-words";
import { releasesDomain } from "@foxing/core";
import { Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState } from "~/components/ui";
import { requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/write";

export async function loader({ context, request }: Route.LoaderArgs) {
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
        <div className="items-start fx-club-detail-row">
          <h1 className="cap-title" data-size="1">
            Your books
          </h1>
          <div className="cap-cluster" data-gap="3">
            <Link to="/write/page" className="cap-btn">
              Your page
            </Link>
            <Link to="/write/new" className="cap-btn" data-variant="primary">
              Start a book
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
          <ul className="divided">
            {releases.map((r) => (
              <li key={r.book.id} className="cap-stack py-2" data-gap="2">
                <h2 className="cap-title" data-size="3">
                  <Link to={`/write/${r.book.id}`}>{r.book.title}</Link>
                  {r.withdrawnAt ? <span className="badge ml-2">Withdrawn</span> : null}
                </h2>
                <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                  {r.chaptersReady} of {count(r.chapterCount, "chapter")} ready
                </p>
                {r.reads.length > 0 ? (
                  <p className="cap-text cap-cluster" data-size="small" data-face="ui" data-gap="3">
                    {r.reads.map((read) => (
                      <Link key={read.id} to={`/reads/${read.slug ?? read.id}`}>
                        {read.title}
                      </Link>
                    ))}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
