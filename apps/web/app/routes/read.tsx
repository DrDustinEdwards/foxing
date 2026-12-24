// The reader route: the loader resolves the readable book, the manifest URL and, for signed-in readers, annotations and saved position; the reader mounts client-only.
import { isAdminEmail } from "@dustinedwards/site-runtime/access";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { bookChapterList, bookKind, bookNotes, views } from "@foxing/core";
import { sessionUserFromRequest } from "~/lib/auth.server";
import { loaderBase } from "~/lib/loader.server";
import type { Locator } from "~/lib/reader/locator";
import { CANVAS_SCRIPT } from "~/lib/reader/settings";
import { ReaderView } from "~/components/reader/reader-view";
import "~/styles/reader-panels.css";
import "~/styles/reader-popovers.css";
import "~/styles/reader-view.css";
import type { Route } from "./+types/read";
import { signInHref } from "@dustinedwards/site-runtime/sign-in-path";
import { noindexPageMeta } from "~/lib/seo";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, env, origin } = loaderBase(context, request);
  const user = await sessionUserFromRequest(request, env);
  const userId = user?.id ?? null;
  const search = new URL(request.url).searchParams;
  const found = await views.readerPage(db, userId, params.slug, search.get("chapter"));
  if (found?.row.slug !== params.slug) throw new Response("Not found", { status: 404 });
  const { page, row } = found;

  // The read whose notes are a layer here: the one the link names, when the reader holds a seat in it, else the first they hold.
  const asked = search.get("read");
  const read = page.shareableClubs.find((r) => r.id === asked) ?? page.shareableClubs[0] ?? null;
  // The same core function the phone's API calls; signed out, only the passages many readers marked on a classic.
  const [layers, after, chapters] = await Promise.all([
    bookNotes(db, userId, row, { read: read?.id }),
    views.afterChapter(db, userId, row, (email) => isAdminEmail(env, email)),
    // Without them the book still opens: there is only no time left and no finish button.
    bookChapterList(db, env.MEDIA, userId, row)
      .then((list) =>
        list.chapters
          .filter((c) => c.isBody)
          .map(({ id, href, title, minutes }) => ({ id, href, title, minutes })),
      )
      .catch((error) => {
        logEvent("reader_chapters_failed", { bookId: row.id, error }, { level: "error" });
        return [];
      }),
  ]);
  const { epubUrl: _epubUrl, ...book } = page.book;

  return {
    book,
    // Absolute, so the <base href> Readium injects into each blob: frame is absolute: relative URLs do not resolve against an opaque blob: base.
    manifestUrl: `${origin}/reader-assets/${book.slug}/manifest.json`,
    drawTitles: bookKind(row) === "release",
    signedIn: !!userId,
    loginHref: signInHref(`/read/${book.slug}`),
    layers,
    after,
    chapters,
    coverUrl: row.coverUrl,
    read,
    initialLocator: page.initialLocator as Locator | null,
  };
}

// The reader is its own document with its own CSP, fixed at load, so a client-side navigation here becomes a full page load.
export async function clientLoader({ request, serverLoader }: Route.ClientLoaderArgs) {
  if (window.location.pathname !== new URL(request.url).pathname) {
    window.location.assign(request.url);
    return new Promise<never>(() => {});
  }
  return serverLoader();
}

export function meta({ loaderData }: Route.MetaArgs) {
  const title = loaderData ? `Reading ${loaderData.book.title}` : "Reader";
  return noindexPageMeta(`${title} | Foxing`);
}

export default function Read({ loaderData }: Route.ComponentProps) {
  return <ReaderView {...loaderData} />;
}

export const handle = { hydrate: true, themeScript: CANVAS_SCRIPT };
