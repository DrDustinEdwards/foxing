import { useReadsIndex } from "@foxing/client";
import { createDb, views } from "@foxing/core";
import type { ReadCard, ReadsIndex } from "@foxing/types";
import { ButtonLink, Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import { readLine } from "@foxing/client/read-words";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/reads";

export async function loader({ context, request }: Route.LoaderArgs): Promise<ReadsIndex> {
  const { env } = context.get(cloudflareContext);
  const { user } = await requireProfile(env, request);
  const db = createDb(env.DB);
  const [mine, listed] = await Promise.all([views.myReads(db, user.id), views.listedReads(db, {})]);
  const held = new Set(mine.map((r) => r.id));
  return { mine, discover: { ...listed, reads: listed.reads.filter((r) => !held.has(r.id)) } };
}

export function meta() {
  return noindexPageMeta("Reads | Foxing");
}

function ReadRow({ read }: { read: ReadCard }) {
  return (
    <Link to={`/reads/${read.slug ?? read.id}`}>
      <div className="cap-card cap-stack" data-gap="2">
        <h3 className="cap-title" data-size="5">
          {read.title}
        </h3>
        {read.book ? (
          <p className="fx-clubs-text">
            {read.book.title} by {read.book.author}
          </p>
        ) : null}
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {readLine(read)}
        </p>
      </div>
    </Link>
  );
}

export default function Reads({ loaderData }: Route.ComponentProps) {
  const { mine, discover } = useReadsIndex(loaderData).data;

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="8">
        <div className="cap-spread" data-gap="5" data-align="center">
          <h1 className="cap-title" data-size="1">
            Reads
          </h1>
          <ButtonLink to="/reads/new" variant="primary">
            Start a read
          </ButtonLink>
        </div>

        <section className="cap-stack" data-gap="5">
          <h2 className="fx-clubs-caps">Your reads</h2>
          {mine.length === 0 ? (
            <EmptyState title="You are not in a read yet." />
          ) : (
            <div className="fx-clubs-grid">
              {mine.map((read) => (
                <ReadRow key={read.id} read={read} />
              ))}
            </div>
          )}
        </section>

        <section className="cap-stack" data-gap="5">
          <h2 className="fx-clubs-caps">Open to join</h2>
          {discover.reads.length === 0 ? (
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              No reads are listed yet.
            </p>
          ) : (
            <div className="fx-clubs-grid">
              {discover.reads.map((read) => (
                <ReadRow key={read.id} read={read} />
              ))}
            </div>
          )}
        </section>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
