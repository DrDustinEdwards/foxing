import { useBookClubsIndex } from "@foxing/client/book-clubs";
import { personName } from "@foxing/client/read-words";
import { createDb, views } from "@foxing/core";
import type { BookClubCard, BookClubsIndex } from "@foxing/types";
import { ButtonLink, Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/clubs";

export async function loader({ context, request }: Route.LoaderArgs): Promise<BookClubsIndex> {
  const { env } = context.get(cloudflareContext);
  const { user } = await requireProfile(env, request);
  return views.bookClubsIndex(createDb(env.DB), user.id);
}

export function meta() {
  return noindexPageMeta("Book clubs | Foxing");
}

function ClubRow({ club }: { club: BookClubCard }) {
  const [now] = club.reading;
  return (
    <Link to={`/clubs/${club.slug ?? club.id}`}>
      <div className="cap-card cap-stack" data-gap="2">
        <h3 className="cap-title" data-size="5">
          {club.name}
        </h3>
        <p className="fx-clubs-text">
          {now?.book ? `Reading ${now.book.title} by ${now.book.author}` : "Between books"}
        </p>
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          Run by {personName(club.leader)} · {club.memberCount}{" "}
          {club.memberCount === 1 ? "member" : "members"}
        </p>
      </div>
    </Link>
  );
}

export default function Clubs({ loaderData }: Route.ComponentProps) {
  const { mine, discover } = useBookClubsIndex(loaderData).data;

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="8">
        <div className="cap-spread" data-gap="5" data-align="center">
          <h1 className="cap-title" data-size="1">
            Book clubs
          </h1>
          <ButtonLink to="/clubs/new" variant="primary">
            Start a club
          </ButtonLink>
        </div>

        <section className="cap-stack" data-gap="5">
          <h2 className="fx-clubs-caps">Your clubs</h2>
          {mine.length === 0 ? (
            <EmptyState title="You are not in a book club yet." />
          ) : (
            <div className="fx-clubs-grid">
              {mine.map((club) => (
                <ClubRow key={club.id} club={club} />
              ))}
            </div>
          )}
        </section>

        <section className="cap-stack" data-gap="5">
          <h2 className="fx-clubs-caps">Open to join</h2>
          {discover.length === 0 ? (
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              No clubs are listed yet.
            </p>
          ) : (
            <div className="fx-clubs-grid">
              {discover.map((club) => (
                <ClubRow key={club.id} club={club} />
              ))}
            </div>
          )}
        </section>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };

export { ErrorBoundary } from "~/components/route-error";
