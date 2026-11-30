import { Breadcrumb } from "capsomer/react/breadcrumb";
import { MONTH_ABBR } from "@foxing/client";
import { catalogRepo } from "@foxing/core";
import { Link, routerRenderLink } from "capsomer/react/link";
import { CoverImage } from "~/components/cover-image";
import { PageShell } from "~/components/page-shell";
import { Container, PageHeader } from "~/components/ui";
import { loaderBase, staticPageHeaders } from "~/lib/loader.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/pick-club";

function pickDate(year: number | null, month: number | null): string | null {
  if (!year) return null;
  return month && month >= 1 && month <= 12 ? `${MONTH_ABBR[month - 1]} ${year}` : String(year);
}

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
  return buildMeta({
    title: `${club.name} picks`,
    description: club.description ?? `Every ${club.name} book club pick, tracked on Foxing.`,
    pathname: location.pathname,
    pageType: "CollectionPage",
  });
}

export default function PickClub({ loaderData }: Route.ComponentProps) {
  const { club } = loaderData;
  const withBooks = club.picks.filter((p) => p.book);

  return (
    <PageShell>
      <Container>
        <Breadcrumb
          className="fx-breadcrumbs"
          renderLink={routerRenderLink}
          items={[
            { label: "Home", href: "/" },
            { label: "Picks", href: "/picks" },
            { label: club.name },
          ]}
        />
        <PageHeader title={club.name} lede={club.description ?? club.curator ?? undefined} />
        <ul className="fx-pick-club-grid">
          {withBooks.map((p) => {
            const b = p.book;
            if (!b) return null;
            const date = pickDate(p.pickYear, p.pickMonth);
            return (
              <li key={p.id} className="cap-card fx-pick-club-card">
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
                    {date ? (
                      <p className="fx-pick-club-caps">
                        {date}
                        {p.category ? ` · ${p.category}` : ""}
                      </p>
                    ) : null}
                    <Link to={`/books/${b.slug}`} className="block">
                      <h2 className="fx-pick-club-title">{b.title}</h2>
                      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                        {b.author}
                      </p>
                    </Link>
                  </div>
                  {p.curatorQuote ? (
                    <p className="italic fx-pick-club-text">&ldquo;{p.curatorQuote}&rdquo;</p>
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

export { ErrorBoundary } from "~/components/route-error";
