import { useReadsIndex } from "@foxing/client";
import { views } from "@foxing/core";
import type { ReadsIndex } from "@foxing/types";
import { ButtonLink } from "capsomer/react/link";
import { Finder, ForYouLists, foundFrom } from "~/components/clubs/finder";
import { PageShell } from "~/components/page-shell";
import { ReadRow } from "~/components/reads/read-row";
import { Container, EmptyState } from "~/components/ui";
import { openPage } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/reads";
import "~/styles/clubs.css";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, userId, url } = await openPage(context, request);
  const found = foundFrom(url);
  const [mine, listed, forYou] = await Promise.all([
    userId ? views.myReads(db, userId) : [],
    views.listedReads(db, found),
    userId ? views.readsForYou(db, userId) : { shelf: [], friends: [] },
  ]);
  const held = new Set(mine.map((r) => r.id));
  const index: ReadsIndex = { mine, discover: { reads: [], nextCursor: null } };
  return {
    index,
    found,
    listed: listed.reads.filter((r) => !held.has(r.id)),
    forYou,
    signedIn: !!userId,
  };
}

export function meta() {
  return noindexPageMeta("Reads | Foxing");
}

export default function Reads({ loaderData }: Route.ComponentProps) {
  const { index, found, listed, forYou, signedIn } = loaderData;
  const { mine } = useReadsIndex(index, signedIn).data;
  const narrowed = !!found.q || !!found.genre;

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

        {signedIn ? (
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
        ) : null}

        <ForYouLists forYou={forYou} what="Reads" row={(read) => <ReadRow read={read} />} />

        <section className="cap-stack" data-gap="5">
          <h2 className="fx-clubs-caps">Open to join</h2>
          <Finder path="/reads" label="Search reads and their books" found={found} />
          {listed.length === 0 ? (
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui" role="status">
              {narrowed
                ? "No read matches. Try other words or another genre."
                : "No reads are listed yet."}
            </p>
          ) : (
            <div className="fx-clubs-grid">
              {listed.map((read) => (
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
