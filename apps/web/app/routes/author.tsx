import { yearText } from "@foxing/client/book-date";
import { catalogRepo } from "@foxing/core";
import { BookCard, BookGrid } from "~/components/book-card";
import { PageShell } from "~/components/page-shell";
import { Breadcrumbs, Container, PageHeader } from "~/components/ui";
import { catalogPageHeaders, loaderBase } from "~/lib/loader.server";
import { jsonLd, thing } from "@drdustinedwards/site-helpers/schema";
import { plural } from "@drdustinedwards/site-helpers/text";
import { SITE_NAME, absoluteUrl, buildMeta } from "~/lib/seo";
import { searchDescription } from "~/lib/search-description";
import type { Route } from "./+types/author";
import { listText } from "capsomer/behavior/hooks";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db } = loaderBase(context, request);
  const author = await catalogRepo.getAuthor(db, params.slug);
  if (!author) throw new Response("Not found", { status: 404 });
  return { author };
}

const yearSpan = (range: Route.ComponentProps["loaderData"]["author"]["yearRange"]) =>
  range && [...new Set([range.first, range.last])].map(yearText).join(" to ");

export const headers = catalogPageHeaders;

export function meta({ loaderData: data, location }: Route.MetaArgs) {
  if (!data) return [{ title: "Author not found | Foxing" }];
  const { author } = data;
  const years = yearSpan(author.yearRange);
  const count = `${author.name}: ${plural(author.bookCount, "public-domain book")} on Foxing${years ? ` (${years})` : ""}`;
  // Three titles, else as many as a search result shows whole.
  const naming = [3, 2, 1].map((shown) => {
    const titles = listText(author.books.slice(0, shown).map((b) => b.title));
    return `${count}${author.bookCount === 1 ? ":" : ", including"} ${titles}.`;
  });
  return [
    ...buildMeta({
      title: author.name,
      description: searchDescription(...naming, `${count}.`),
      pathname: location.pathname,
      type: "profile",
      pageType: "CollectionPage",
      breadcrumbs: [
        { name: SITE_NAME, path: "/" },
        { name: "Books", path: "/books" },
        { name: author.name, path: `/authors/${author.slug}` },
      ],
    }),
    jsonLd(
      thing("Person", {
        name: author.name,
        url: absoluteUrl(`/authors/${author.slug}`),
      }),
    ),
  ];
}

export default function Author({ loaderData }: Route.ComponentProps) {
  const { author } = loaderData;
  const years = yearSpan(author.yearRange);

  return (
    <PageShell>
      <Container>
        <Breadcrumbs
          trail={[
            { label: "Home", to: "/" },
            { label: "Books", to: "/books" },
            { label: author.name },
          ]}
        />
        <PageHeader
          title={author.name}
          lede={`${plural(author.bookCount, "book")}${years ? `, ${years}` : ""}`}
        />
        <BookGrid>
          {author.books.map((b, i) => (
            <BookCard key={b.slug} book={b} position={i} headingLevel={2} />
          ))}
        </BookGrid>
      </Container>
    </PageShell>
  );
}
