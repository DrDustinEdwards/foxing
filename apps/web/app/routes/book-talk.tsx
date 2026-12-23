import { adminEmails } from "@dustinedwards/site-runtime/access";
import { useReadLive } from "@foxing/client";
import { useBookForum } from "@foxing/client/book-clubs";
import { bookForum, catalogRepo, createDb } from "@foxing/core";
import { plural } from "@drdustinedwards/site-helpers/text";
import type { BookForumPage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Form, redirect } from "react-router";
import { PageShell } from "~/components/page-shell";
import { ThreadsSection } from "~/components/reads/threads";
import { Container } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import { gated } from "~/lib/read-talk.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/book-talk";

async function openBook({ context, request, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user } = await requireProfile(env, request);
  const db = createDb(env.DB);
  const book = await catalogRepo.getBookByIdOrSlug(db, params.slug, user.id);
  if (!book) throw new Response("Not found", { status: 404 });
  return { db, bucket: env.MEDIA, viewerId: user.id, book, admins: adminEmails(env) };
}

export async function loader(args: Route.LoaderArgs) {
  const { db, bucket, viewerId, book, admins } = await openBook(args);
  // Reading makes nothing: the talk page is made when a reader opens it (the action).
  const page = await gated(async () => ({
    forum: (await bookForum.findForum(db, viewerId, book))
      ? await bookForum.forumPage(db, bucket, viewerId, book, admins)
      : null,
  }));
  return { page: page.forum, book: { slug: book.slug, title: book.title } };
}

/** Opens the book's talk page, or a chapter's thread on it, made the first time a reader who has got that far asks. */
export async function action(args: Route.ActionArgs) {
  const { db, bucket, viewerId, book, admins } = await openBook(args);
  const chapterId = (await args.request.formData()).get("chapter");
  const home = `/books/${book.slug}/talk`;
  if (typeof chapterId !== "string") {
    await gated(() => bookForum.forumPage(db, bucket, viewerId, book, admins));
    return redirect(home);
  }
  const { thread } = await gated(() =>
    bookForum.forumChapter(db, viewerId, book, admins, chapterId),
  );
  return redirect(`${home}/t/${thread.id}`);
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(`Talk about ${loaderData?.book.title ?? "this book"} | Foxing`);
}

export default function BookTalk({ loaderData }: Route.ComponentProps) {
  const { book, page } = loaderData;
  const home = `/books/${book.slug}`;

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

        {page ? (
          <Talk book={book} seed={page} />
        ) : (
          <Form method="post" className="cap-stack" data-gap="4" data-align="start">
            <p className="cap-text">Nobody has talked about this book yet.</p>
            <button type="submit" className="cap-btn" data-variant="primary">
              Start the talk
            </button>
          </Form>
        )}
      </Container>
    </PageShell>
  );
}

function Talk({ book, seed }: { book: { slug: string }; seed: BookForumPage }) {
  const page = useBookForum(book.slug, seed).data;
  useReadLive(page.forum.id);
  return (
    <>
      <ThreadsSection
        readId={page.forum.id}
        base={`/books/${book.slug}/talk`}
        threads={page.threads}
        canWrite={page.canWrite}
      />

      {page.chapters.length > 0 ? (
        <Form method="post" className="cap-stack" data-gap="4">
          <h2 className="cap-title" data-size="3">
            Chapter by chapter
          </h2>
          <ul className="cap-stack" data-gap="3">
            {page.chapters.map((c) => (
              <li key={c.chapterId} className="cap-card cap-spread" data-gap="4">
                {c.open ? (
                  <button
                    type="submit"
                    name="chapter"
                    value={c.chapterId}
                    className="fx-club-thread-link"
                  >
                    {c.title}
                  </button>
                ) : (
                  <span className="cap-text" data-tone="dim">
                    {c.title}
                  </span>
                )}
                <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                  {c.open ? plural(c.postCount, "post") : "Opens when you get here"}
                </span>
              </li>
            ))}
          </ul>
        </Form>
      ) : null}
    </>
  );
}

export const handle = { hydrate: true };
