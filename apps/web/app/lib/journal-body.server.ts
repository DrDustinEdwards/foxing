// A Journal post's Markdown as HTML through Prelum's render (no math: `$` stays text). The output scan is on, so a body that renders outside the allowlist is refused. Shared by the journal route and Carrel's preview.
import { render } from "@drdustinedwards/site-helpers/render/nomath";
import { editorialPack } from "@drdustinedwards/site-helpers/render/packs";
import type { catalogRepo, Db } from "@foxing/core";
import type { JournalPost } from "@foxing/types";
import { journalBodyImages, journalCovers } from "./journal-images.server";
import { memoRender } from "./render-memo.server";

export async function renderJournalBody(db: Db, slug: string, content: string): Promise<string> {
  const { resolveImage, media } = await journalBodyImages(db, content);
  const { html } = await render({
    file: `journal/${slug}`,
    body: content.replace(/([("])\/book\//g, "$1/books/"),
    resolveImage,
    // `:::chart` is Prelum's editorial pack; a chart with no title or too many series is refused.
    options: {
      media,
      assertSafe: true,
      packs: [editorialPack({ assetPrefix: "fx-", strictCharts: true })],
    },
  });
  return html;
}

/** A published post's body, from the stored render when another data center made one. */
export const publishedJournalBody = (
  db: Db,
  env: Pick<Env, "CF_VERSION_METADATA">,
  { slug, content }: { slug: string; content: string },
) =>
  memoRender(db, `journal/${slug}`, content, env.CF_VERSION_METADATA?.id ?? "", () =>
    renderJournalBody(db, slug, content),
  );

/** The body and cover the API sends the phone. */
export async function drawJournalPost(
  env: Pick<Env, "CF_VERSION_METADATA">,
  db: Db,
  post: catalogRepo.JournalPost,
): Promise<Pick<JournalPost, "html" | "cover">> {
  const url = post.coverImageUrl;
  const [html, covers] = await Promise.all([
    publishedJournalBody(db, env, post),
    url ? journalCovers(db, [url]) : null,
  ]);
  const cover = url ? covers?.get(url) : undefined;
  return {
    html,
    cover: cover
      ? {
          src: cover.src,
          alt: post.coverImageAlt ?? "",
          width: cover.width ?? null,
          height: cover.height ?? null,
        }
      : null,
  };
}
