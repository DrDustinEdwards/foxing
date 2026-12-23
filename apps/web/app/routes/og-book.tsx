import { toBase64 } from "@dustinedwards/site-runtime/encoding";
import { cardText } from "@dustinedwards/site-runtime/share-card";
import { catalogRepo } from "@foxing/core";
import { loaderBase } from "~/lib/loader.server";
import { cardFrame, ogCard } from "~/lib/og.server";
import type { Route } from "./+types/og-book";
import { COVER_ORIGIN, SITE_ORIGIN } from "~/lib/origins";

async function coverDataUri(env: Env, url: string): Promise<string | null> {
  if (!url.startsWith(`${COVER_ORIGIN}/`)) return null;
  const object = await env.COVERS.get(url.slice(COVER_ORIGIN.length + 1));
  if (!object) return null;
  const type = object.httpMetadata?.contentType ?? "image/jpeg";
  return `data:${type};base64,${toBase64(await object.arrayBuffer())}`;
}

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, env } = loaderBase(context, request);
  const book = await catalogRepo.getPublicBook(db, params.slug);
  if (!book) throw new Response("Not found", { status: 404 });

  const drawnFrom = { v: String(book.updatedAt?.getTime() ?? 0) };
  const card = await ogCard(`book/${book.slug}`, drawnFrom, async ({ titleFamily }) => {
    const cover = book.coverUrl ? await coverDataUri(env, book.coverUrl) : null;
    const title = cardText(book.title.length > 80 ? `${book.title.slice(0, 77)}...` : book.title);
    return cardFrame(
      `<div style="display:flex;font-family:'${titleFamily}';font-size:${title.length > 40 ? 56 : 70}px;font-weight:600;color:#16100B;line-height:1.05;">${title}</div>` +
        `<div style="display:flex;margin-top:28px;font-size:34px;color:#3E3028;">by ${cardText(book.author)}</div>`,
      {
        foot: "Read the classics, free",
        side: cover
          ? `<div style="display:flex;width:340px;height:100%;align-items:center;"><img src="${cover}" width="340" height="510" style="border-radius:10px;object-fit:cover;box-shadow:0 20px 45px rgba(22,16,11,0.28);"/></div>`
          : "",
      },
    );
  });

  return card.status === 503 ? Response.redirect(book.coverUrl ?? SITE_ORIGIN, 302) : card;
}
