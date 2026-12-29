import { MONTH_ABBR, monthText } from "@foxing/client";
import { catalogRepo } from "@foxing/core";
import { Link } from "capsomer/react/link";
import { CoverImage } from "~/components/cover-image";
import { PageShell } from "~/components/page-shell";
import { Breadcrumbs, Container, EmptyState, PageHeader } from "~/components/ui";
import { loaderBase, staticPageHeaders } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import { searchDescription } from "~/lib/search-description";
import type { Route } from "./+types/pick-club";
import "~/styles/clubs.css";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db } = loaderBase(context, request);
  const club = await catalogRepo.getClubBySlug(db, params.clubSlug);
  if (!club) throw new Response("Not found", { status: 404 });
  return { club };
}

export const headers = staticPageHeaders;

export function meta({ loaderData: data, location }: Route.MetaArgs) {
  if (!data) return [{ title: "Book club not found | Foxing" }];
  const { club } = data;
  const plain = `${club.name} book club picks on Foxing.`;
  const description = club.description ?? plain;
  return buildMeta({
    title: `${club.name} picks`,
    description: searchDescription(description, plain),
    socialDescription: description,
    pathname: location.pathname,
    pageType: "CollectionPage",
  });
}

export default function PickClub({ loaderData }: Route.ComponentProps) {
  const { club } = loaderData;

  return (
    <PageShell>
      <Container>
        <Breadcrumbs
          trail={[
            { label: "Home", to: "/" },
            { label: "Picks", to: "/picks" },
            { label: club.name },
          ]}
        />
        <PageHeader title={club.name} lede={club.description ?? club.curator ?? undefined} />
        {club.picks.length === 0 ? <EmptyState title="No picks yet" /> : null}
        <ul className="fx-card-grid fx-pick-club-grid">
          {club.picks.map(({ book: b, ...p }) => {
            const line = [
              p.pickYear && monthText(p.pickYear, p.pickMonth, MONTH_ABBR),
              p.category,
            ].filter(Boolean);
            return (
              <li key={p.id} className="cap-card fx-card-row">
                <Link to={`/books/${b.slug}`} className="cap-keep fx-pick-club-link">
                  <CoverImage
                    src={b.coverUrl}
                    alt={`${b.title} by ${b.author}`}
                    fallbackLabel={b.title}
                    use="coverThumb"
                    sizes="80px"
                  />
                </Link>
                <div className="cap-stack cap-shrink" data-gap="3">
                  <div className="cap-stack" data-gap="2">
                    {line.length > 0 ? <p className="group-label">{line.join(" · ")}</p> : null}
                    <Link to={`/books/${b.slug}`} className="block">
                      <h2 className="fx-item-title">{b.title}</h2>
                      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                        {b.author}
                      </p>
                    </Link>
                  </div>
                  {p.curatorQuote ? (
                    <p className="italic fx-prose-muted">&ldquo;{p.curatorQuote}&rdquo;</p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </Container>
    </PageShell>
  );
}
