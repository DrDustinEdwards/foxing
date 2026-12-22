import { useFeed } from "@foxing/client";
import { createDb, views } from "@foxing/core";
import { ButtonLink, Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { FeedRows } from "~/components/social/feed-rows";
import { Container, EmptyState, PageHeader } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/feed";
import { noindexPageMeta } from "~/lib/seo";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user } = await requireProfile(env, request);
  const url = new URL(request.url);
  const cursor = url.searchParams.get("cursor");
  const page = await views.feed(createDb(env.DB), user.id, cursor);
  return { page, cursor };
}

export function meta() {
  return noindexPageMeta("Friends | Foxing");
}

export default function Feed({ loaderData }: Route.ComponentProps) {
  const { rows, nextCursor } = useFeed(loaderData.cursor, loaderData.page).data;

  return (
    <PageShell>
      <Container>
        <PageHeader
          title="Friends"
          actions={
            <ButtonLink to="/people" className="cap-keep">
              People
            </ButtonLink>
          }
        />

        <div className="cap-stack" data-gap="6">
          {rows.length === 0 ? (
            <EmptyState title="Nothing from friends yet" />
          ) : (
            <FeedRows rows={rows} />
          )}

          {nextCursor ? (
            <div className="cap-text" data-align="center">
              <Link
                to={`/feed?cursor=${encodeURIComponent(nextCursor)}`}
                className="cap-text link"
                data-size="small"
                data-face="ui"
              >
                Older activity
              </Link>
            </div>
          ) : null}
        </div>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
