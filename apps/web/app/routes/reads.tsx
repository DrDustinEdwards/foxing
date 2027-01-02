import { useMyReads } from "@foxing/client";
import { views } from "@foxing/core";
import { ButtonLink } from "capsomer/react/link";
import { address, Finder, ForYouLists, foundFrom } from "~/components/clubs/finder";
import { HowBox } from "~/components/clubs/how";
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
    views.listedReads(
      db,
      {
        q: found.q,
        genre: found.genre,
        bookId: found.book,
        cursor: url.searchParams.get("cursor") ?? undefined,
      },
      userId ?? undefined,
    ),
    userId ? views.readsForYou(db, userId) : { shelf: [], friends: [] },
  ]);
  return {
    mine,
    found,
    listed: listed.reads,
    more: listed.nextCursor && address("/reads", { ...found, cursor: listed.nextCursor }),
    forYou,
    signedIn: !!userId,
  };
}

export function meta() {
  return noindexPageMeta("Reads | Foxing");
}

/** What a read is, in the order it happens. */
const HOW = [
  "A read is one book with a group",
  "You read it a chapter at a time",
  "Each chapter has its own talk",
  "Spoilers stay covered until you reach that chapter",
  "Whoever starts the read leads it",
];

export default function Reads({ loaderData }: Route.ComponentProps) {
  const { found, listed, more, forYou, signedIn } = loaderData;
  const mine = useMyReads(loaderData.mine, signedIn).data;
  const narrowed = !!found.q || !!found.genre || !!found.book;
  // Nothing to join and nothing searched for: the page says what a read is.
  const empty = listed.length === 0 && !narrowed;

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="8">
        <div className="cap-spread" data-gap="5" data-align="center">
          <h1 className="fx-head" data-size="poster">
            Reads
          </h1>
          {empty ? null : (
            <ButtonLink to="/reads/new" variant="primary">
              Start a read
            </ButtonLink>
          )}
        </div>

        {signedIn ? (
          <section className="cap-stack" data-gap="5">
            <h2 className="fx-head" data-size="block">
              Your reads
            </h2>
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

        {empty ? (
          <HowBox title="How a read works" items={HOW}>
            <ButtonLink to="/reads/new" variant="primary">
              Start a read
            </ButtonLink>
            <ButtonLink to="/clubs">See book clubs</ButtonLink>
          </HowBox>
        ) : (
          <section className="cap-stack" data-gap="5">
            <h2 className="fx-head" data-size="block">
              Open to join
            </h2>
            <Finder path="/reads" label="Search reads and their books" found={found} />
            {listed.length === 0 ? (
              <p
                className="cap-text"
                data-size="small"
                data-tone="dim"
                data-face="ui"
                role="status"
              >
                No read matches. Try other words or another genre.
              </p>
            ) : (
              <div className="fx-clubs-grid">
                {listed.map((read) => (
                  <ReadRow key={read.id} read={read} />
                ))}
              </div>
            )}
            {more ? (
              <p>
                <ButtonLink to={more}>More reads</ButtonLink>
              </p>
            ) : null}
          </section>
        )}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
