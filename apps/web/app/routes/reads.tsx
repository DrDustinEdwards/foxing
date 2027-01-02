import { useMyReads } from "@foxing/client";
import { views } from "@foxing/core";
import { ButtonLink } from "capsomer/react/link";
import { address, Finder, ForYouLists, foundFrom } from "~/components/clubs/finder";
import { HowBox } from "~/components/clubs/how";
import { CoverShelf } from "~/components/cover-shelf";
import { PageShell } from "~/components/page-shell";
import { ReadRow } from "~/components/reads/read-row";
import { Container, EmptyState } from "~/components/ui";
import { featuredRow } from "~/lib/library-row.server";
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
  const narrowed = !!found.q || !!found.genre || !!found.book;
  return {
    mine,
    found,
    // With nothing open to join, the page offers well-known books to start one on.
    books: listed.reads.length === 0 && !narrowed ? await featuredRow(db) : [],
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
  "Pick one book and read it together",
  "Go a chapter at a time",
  "Talk about each chapter as you reach it",
  "Your friends' notes stay hidden until you reach that chapter",
  "Invite your friends and start whenever you like",
];

export default function Reads({ loaderData }: Route.ComponentProps) {
  const { found, listed, more, forYou, signedIn, books } = loaderData;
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
          <>
            <HowBox title="Read a book with friends" items={HOW}>
              <ButtonLink to="/reads/new" variant="primary">
                Start a read
              </ButtonLink>
              <ButtonLink to="/clubs">See book clubs</ButtonLink>
            </HowBox>
            {books.length > 0 ? (
              <CoverShelf
                id="books"
                to="/books"
                name="Books to read together"
                count={books.length}
                books={books}
                first={false}
              />
            ) : null}
          </>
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
