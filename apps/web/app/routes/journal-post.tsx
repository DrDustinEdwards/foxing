import { goneResponse, renameRedirect } from "@dustinedwards/site-runtime/url";
import { catalogRepo } from "@foxing/core";
import { journalPreviewContext } from "~/context";
import { PageShell } from "~/components/page-shell";
import { Picture } from "capsomer/react/picture";
import { Breadcrumbs, Container, TagPill } from "~/components/ui";
import { pictureProps } from "@dustinedwards/site-runtime/image";
import { formatDate } from "capsomer/behavior/time";
import { publishedJournalBody, renderJournalBody } from "~/lib/journal-body.server";
import { journalArticleImages, journalCovers } from "~/lib/journal-images.server";
import { listingPageHeaders, loaderBase } from "~/lib/loader.server";
import { jsonLd } from "@drdustinedwards/site-helpers/schema";
import { titleCase } from "@drdustinedwards/site-helpers/text";
import { articleLd, buildMeta, journalSeriesPath, journalTagPath } from "~/lib/seo";
import { SeriesNav } from "capsomer/react/series-nav";
import seriesCss from "~/styles/journal-series.css?url";
import { searchDescription } from "~/lib/search-description";
import type { Route } from "./+types/journal-post";
import { markup } from "capsomer/behavior/trusted-html";
import "~/styles/journal.css";
import "~/styles/prose.css";
import "capsomer/chart-frame.css";
import "capsomer/enarratio.css";

// A Carrel preview of a part not yet live joins at its part number, so the preview shows the nav the post will have.
function seriesNav(
  post: { slug: string; title: string; series: string | null; seriesPart: number | null },
  live: Array<{ slug: string; title: string; seriesPart: number | null }>,
) {
  const parts = live.some((p) => p.slug === post.slug)
    ? live
    : [...live, post].sort(
        (a, b) =>
          (a.seriesPart ?? Number.POSITIVE_INFINITY) - (b.seriesPart ?? Number.POSITIVE_INFINITY),
      );
  return {
    name: post.series ?? "",
    href: journalSeriesPath(post.series ?? ""),
    current: `/journal/${post.slug}`,
    parts: parts.map((p) => ({ href: `/journal/${p.slug}`, title: p.title })),
  };
}

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, env } = loaderBase(context, request);
  const preview = context.get(journalPreviewContext);
  const post = preview ?? (await catalogRepo.getPostBySlug(db, params.slug));
  if (!post) {
    // A renamed post's old address redirects permanently (renameRedirect follows a chain in one hop); read only on a miss.
    const moved = await renameRedirect(request, {
      prefix: "/journal/",
      renames: (slug) => catalogRepo.getJournalSlugRedirect(db, slug),
    });
    if (moved) throw moved;
    if (await catalogRepo.isJournalPostWithdrawn(db, params.slug)) {
      throw (
        goneResponse(request, [`/journal/${params.slug}`]) ??
        new Response("Not found", { status: 404 })
      );
    }
    throw new Response("Not found", { status: 404 });
  }

  // The stored render is read beside the post's other reads: one wave after the post itself.
  const [cover, articleImages, author, seriesParts, html] = await Promise.all([
    post.coverImageUrl
      ? journalCovers(db, [post.coverImageUrl]).then((covers) =>
          covers.get(post.coverImageUrl ?? ""),
        )
      : undefined,
    journalArticleImages(db, post.coverImageUrl ?? post.ogImageUrl),
    catalogRepo.getJournalAuthor(db, post),
    post.series ? catalogRepo.listJournalSeriesParts(db, post.series) : [],
    // A preview renders the draft as it is; a published post reads its stored render when another data center made one.
    preview ? renderJournalBody(db, post.slug, post.content) : publishedJournalBody(db, env, post),
  ]);

  return {
    html,
    cover,
    articleImages,
    preview: preview !== null,
    author,
    series: post.series ? seriesNav(post, seriesParts) : null,
    post: {
      slug: post.slug,
      title: post.title,
      excerpt: post.excerpt,
      coverImageUrl: post.coverImageUrl,
      coverImageAlt: post.coverImageAlt,
      coverFocus: post.coverFocus,
      tags: post.tags,
      readingTimeMinutes: post.readingTimeMinutes,
      publishedAt: post.showPublishedAt ? post.publishedAt : null,
      updatedAt: post.showUpdatedAt ? post.updatedAt : null,
      ogTitle: post.ogTitle,
      ogDescription: post.ogDescription,
      canonicalUrl: post.canonicalUrl,
      ogImageUrl: post.ogImageUrl,
      ogImageAlt: post.ogImageAlt,
      noindex: post.noindex,
    },
  };
}

export const headers = listingPageHeaders;

export function meta({ loaderData: data, location }: Route.MetaArgs) {
  if (!data) return [{ title: "Essay not found | Foxing" }];
  const { post, articleImages, author } = data;
  const description =
    post.ogDescription ?? post.excerpt ?? `${post.title}, from the Foxing Journal.`;
  const meta = buildMeta({
    title: post.ogTitle ?? post.title,
    description: searchDescription(description, `${post.title}, from the Foxing Journal.`),
    socialDescription: description,
    pathname: location.pathname,
    image: post.ogImageUrl ?? post.coverImageUrl ?? undefined,
    imageAlt: (post.ogImageUrl ? post.ogImageAlt : post.coverImageAlt) ?? undefined,
    canonical: post.canonicalUrl ?? undefined,
    noindex: post.noindex,
    type: "article",
  });
  return [
    ...(data.preview
      ? [
          ...meta.filter((m) => !("name" in m && m.name === "robots")),
          { name: "robots", content: "noindex" },
        ]
      : meta),
    jsonLd(
      articleLd({
        slug: post.slug,
        title: post.title,
        excerpt: post.excerpt,
        coverImageUrl: post.coverImageUrl,
        articleImages,
        publishedAt: post.publishedAt,
        updatedAt: post.updatedAt,
        author,
      }),
    ),
  ];
}

export default function JournalPost({ loaderData }: Route.ComponentProps) {
  const { post, html, cover, author, series } = loaderData;
  const published = formatDate(post.publishedAt);

  return (
    <PageShell>
      <Container>
        <Breadcrumbs
          trail={[
            { label: "Home", to: "/" },
            { label: "Journal", to: "/journal" },
            { label: post.title },
          ]}
        />
        {/* h-entry and e-content name the post's own text for site-api's webmention hook, which
            sends to the links inside it only. No style reads either class. */}
        <article className="h-entry">
          <header className="cap-stack fx-journal-post-head" data-gap="5">
            <h1 className="fx-journal-post-title">{post.title}</h1>
            <div className="cap-cluster fx-ui-dim fx-journal-row-2">
              {author ? (
                <span>
                  By <span className="p-author h-card">{author}</span>
                </span>
              ) : null}
              {author && published ? <span aria-hidden="true">·</span> : null}
              {published ? <span>{published}</span> : null}
              {post.readingTimeMinutes ? (
                <>
                  {author || published ? <span aria-hidden="true">·</span> : null}
                  <span>{post.readingTimeMinutes} min read</span>
                </>
              ) : null}
              {post.tags?.map((t) => (
                <TagPill key={t} to={journalTagPath(t)}>
                  {titleCase(t)}
                </TagPill>
              ))}
            </div>
          </header>

          {cover ? (
            <Picture
              picture={pictureProps(cover, {
                alt: post.coverImageAlt ?? "",
                priority: true,
                className: "fx-journal-post-img",
                focus: post.coverFocus,
              })}
            />
          ) : null}

          {series ? (
            <>
              <link rel="stylesheet" href={seriesCss} precedence="default" />
              <SeriesNav {...series} />
            </>
          ) : null}

          {/* Raw HTML: trusted CMS markdown. */}
          <div
            className="article-prose e-content"
            data-island={html.includes("cap-chart") ? "charts" : undefined}
            dangerouslySetInnerHTML={markup(html)}
          />
        </article>
      </Container>
    </PageShell>
  );
}
