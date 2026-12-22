import { adminEmails } from "@dustinedwards/site-runtime/access";
import { useReadLive } from "@foxing/client";
import { useBookForum } from "@foxing/client/book-clubs";
import { bookForum, catalogRepo, createDb } from "@foxing/core";
import { Link } from "capsomer/react/link";
import { redirect } from "react-router";
import { PageShell } from "~/components/page-shell";
import { ThreadsSection } from "~/components/reads/read-talk";
import { Container } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import { gated } from "~/lib/read-talk.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/book-talk";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user } = await requireProfile(env, request);
  const db = createDb(env.DB);
  const book = await catalogRepo.getBookByIdOrSlug(db, params.slug);
  if (!book) throw new Response("Not found", { status: 404 });
  const admins = adminEmails(env);
  // A chapter's thread is made the first time someone who has got that far asks for it.
  const chapterId = new URL(request.url).searchParams.get("chapter");
  if (chapterId) {
    const at = await gated(() => bookForum.forumChapter(db, user.id, book, admins, chapterId));
    throw redirect(`/books/${book.slug}/talk/t/${at.thread.id}`);
  }
  const page = await gated(() => bookForum.forumPage(db, env.MEDIA, user.id, book, admins));
  return { page, book: { slug: book.slug, title: book.title, author: book.author } };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(`Talk about ${loaderData?.book.title ?? "this book"} | Foxing`);
}

export default function BookTalk({ loaderData }: Route.ComponentProps) {
  const { book } = loaderData;
  const page = useBookForum(book.slug, loaderData.page).data;
  const home = `/books/${book.slug}`;
  useReadLive(page.forum.id);

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="3">
          <p>
            <Link to={home} className="fx-club-thread-link">
              &larr; {book.title}
            </Link>
          </p>
          <h1 className="cap-title" data-size="1">
            Talk about {book.title}
          </h1>
          <p className="cap-text" data-tone="dim">
            Open to every reader. A chapter's talk opens when you have read that far, so nothing
            here gets ahead of you.
          </p>
        </div>

        <ThreadsSection
          readId={page.forum.id}
          slug={book.slug}
          base={`${home}/talk`}
          threads={page.threads}
          canWrite={page.canWrite}
          search
        />

        {page.chapters.length > 0 ? (
          <section className="cap-stack" data-gap="4">
            <h2 className="cap-title" data-size="3">
              Chapter by chapter
            </h2>
            <ul className="cap-stack" data-gap="3">
              {page.chapters.map((c) => (
                <li key={c.chapterId} className="cap-card cap-spread" data-gap="4">
                  {c.open ? (
                    <Link to={`${home}/talk?chapter=${c.chapterId}`}>{c.title}</Link>
                  ) : (
                    <span className="cap-text" data-tone="dim">
                      {c.title}
                    </span>
                  )}
                  <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                    {c.open
                      ? c.postCount === 1
                        ? "1 post"
                        : `${c.postCount} posts`
                      : "Opens when you get here"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };

export { ErrorBoundary } from "~/components/route-error";
