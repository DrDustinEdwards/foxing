import { plural } from "@drdustinedwards/site-helpers/text";
import { useShelf } from "@foxing/client";
import { views } from "@foxing/core";
import { Link } from "capsomer/react/link";
import { BookCard, BookGrid } from "~/components/book-card";
import { PageShell } from "~/components/page-shell";
import { Container } from "~/components/ui";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/shelf-detail";
import { noindexPageMeta } from "~/lib/seo";
import "~/styles/stats.css";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, user } = await requireProfile(context, request);
  const detail = await views.shelfDetail(db, user.id, params.id);
  if (!detail) throw new Response("Not found", { status: 404 });
  return detail;
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(loaderData ? `${loaderData.shelf.name} | Foxing` : "Shelf | Foxing");
}

export default function ShelfDetail({ loaderData }: Route.ComponentProps) {
  const { shelf, books } = useShelf(loaderData.shelf.id, loaderData).data;
  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="3">
          <p>
            <Link to="/library" className="fx-ui fx-shelf-detail-link">
              All shelves
            </Link>
          </p>
          <h1 className="fx-title-1">{shelf.name}</h1>
          {shelf.description ? <p className="fx-shelf-detail-text">{shelf.description}</p> : null}
        </div>

        <div className="cap-stack" data-gap="5">
          <p className="cap-meta">{plural(books.length, "book")}</p>
          {books.length === 0 ? (
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              No books yet.
            </p>
          ) : (
            <BookGrid>
              {books.map((b) => (
                <BookCard key={b.slug} book={b} headingLevel={2} />
              ))}
            </BookGrid>
          )}
        </div>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
