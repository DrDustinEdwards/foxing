// A writer's page at /writers/:username: who they are, the membership, following, and their books a chapter at a time.
import { isAdminEmail } from "@dustinedwards/site-runtime/access";
import { signInHref } from "@dustinedwards/site-runtime/sign-in-path";
import { personName, priceWords } from "@foxing/client/read-words";
import { useWriterPage } from "@foxing/client/writers";
import { views } from "@foxing/core";
import type { WriterBook, WriterPage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { useNavigate } from "react-router";
import { PaidNote } from "~/components/reads/paid-note";
import { BookLinks, BuyBook } from "~/components/finished-book";
import { PageShell } from "~/components/page-shell";
import { ReadRow } from "~/components/reads/read-row";
import { FollowButton } from "~/components/social/follow-button";
import { SafetyActions } from "~/components/social/safety-actions";
import { Container } from "~/components/ui";
import { AdultsOnly, Membership, ShareEmail, Support } from "~/components/writer-membership";
import { sessionUserFromRequest } from "~/lib/auth.server";
import { loaderBase } from "~/lib/loader.server";
import { buildMeta, noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/writer";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, env } = loaderBase(context, request);
  const user = await sessionUserFromRequest(request, env);
  const page = await views.writerPage(db, params.username, user?.id ?? null, (email) =>
    isAdminEmail(env, email),
  );
  if (!page) throw new Response("Not found", { status: 404 });
  return { page, signedIn: !!user };
}

export function meta({ loaderData, location }: Route.MetaArgs) {
  const page = loaderData?.page;
  if (!page) return noindexPageMeta("Writer | Foxing");
  const name = personName(page.writer);
  return buildMeta({
    title: name,
    description: page.about ?? `Books by ${name} on Foxing, a chapter at a time.`,
    pathname: location.pathname,
    type: "profile",
    noindex: !page.isOpen || page.adultsOnly || page.books.length === 0,
    pageType: "ProfilePage",
  });
}

function freeWords(book: WriterBook, members: boolean): string {
  const { freeChapters: n, freeAfterDays: days } = book;
  if (days === 0) return "Every chapter is free as it opens.";
  const first = n === 1 ? "The first chapter is free." : `The first ${n} chapters are free.`;
  const who = members ? "members get them" : "they open";
  if (days === null) return members ? `${first} The rest are for members.` : first;
  return `${first} Later ones are free ${days} ${days === 1 ? "day" : "days"} after ${who}.`;
}

function Book({
  book,
  page,
  loginHref,
}: {
  book: WriterBook;
  page: WriterPage;
  loginHref: string | null;
}) {
  const { viewer } = page;
  const members = !!page.price;
  // The day that is theirs: the writer and a member read a chapter as it opens, anyone else when it is free.
  const member =
    viewer.isOwner || viewer.seat?.status === "active" || viewer.seat?.status === "past_due";
  return (
    <section className="cap-stack" data-gap="4">
      <div className="cap-stack" data-gap="2">
        <h2 className="cap-title" data-size="3">
          {book.book.title}
        </h2>
        {book.description ? <p className="fx-club-detail-text">{book.description}</p> : null}
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {freeWords(book, members)}
          {viewer.isOwner && book.price ? ` The ebook sells for ${priceWords(book.price)}.` : ""}
        </p>
        {book.isBought ? (
          <BookLinks book={book.book} />
        ) : book.price && !viewer.isOwner ? (
          <BuyBook book={book} adult={viewer.adult} loginHref={loginHref} />
        ) : null}
      </div>
      {book.chapters.length === 0 ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          No chapters are set yet.
        </p>
      ) : (
        <ol className="cap-stack" data-gap="2">
          {book.chapters.map((c) => (
            <li key={c.chapterId} className="fx-club-schedule-card-4">
              {c.isOpen ? (
                <Link to={`/read/${book.book.slug}?chapter=${c.chapterId}`}>{c.title}</Link>
              ) : (
                <span className="cap-text" data-tone="dim">
                  {c.title}
                </span>
              )}
              {c.isOpen && !viewer.isOwner ? null : (
                <span className="fx-club-schedule-caps">
                  {member ? (
                    <Time at={c.opensAt} format="date" />
                  ) : c.freeAt ? (
                    <>
                      Free <Time at={c.freeAt} format="date" />
                    </>
                  ) : (
                    "Members"
                  )}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Recommends({ page }: { page: WriterPage }) {
  if (page.recommends.length === 0) return null;
  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="4">
        {personName(page.writer)} recommends
      </h2>
      <ul className="cap-stack" data-gap="3">
        {page.recommends.map((w) => (
          <li key={w.id} className="cap-stack" data-gap="1">
            <Link to={`/writers/${w.username}`}>{personName(w)}</Link>
            {w.about ? (
              <span
                className="cap-text cap-clamp"
                data-size="small"
                data-tone="muted"
                data-lines="2"
              >
                {w.about}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function Writer({ loaderData, params }: Route.ComponentProps) {
  const { signedIn } = loaderData;
  const navigate = useNavigate();
  const page = useWriterPage(params.username, loaderData.page).data;
  const { writer, viewer } = page;
  const name = personName(writer);
  const loginHref = signInHref(`/writers/${writer.username}`);

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <PaidNote />
        <header className="cap-stack" data-gap="3">
          <h1 className="cap-title" data-size="1">
            {name}
          </h1>
          <p className="cap-text" data-size="small" data-face="ui">
            <Link to={`/u/${writer.username}`}>@{writer.username}</Link>
          </p>
          {page.about ? <p className="fx-club-detail-text">{page.about}</p> : null}
          {viewer.isOwner ? (
            <p className="cap-text" data-size="small" data-face="ui">
              {page.isOpen ? "" : "Closed: only you and your members see this page. "}
              <Link to="/write/page">Change your page</Link>
            </p>
          ) : (
            <FollowButton userId={writer.id} following={viewer.isFollowing} signedIn={signedIn} />
          )}
          {viewer.isFollowing ? <ShareEmail page={page} /> : null}
        </header>

        <div className="fx-club-detail-grid">
          <div className="cap-stack" data-gap="7">
            <AdultsOnly page={page} loginHref={signedIn ? null : loginHref} />
            {page.books.length === 0 ? (
              <p className="cap-text" data-tone="dim">
                No books here yet.
              </p>
            ) : (
              page.books.map((b) => (
                <Book
                  key={b.book.id}
                  book={b}
                  page={page}
                  loginHref={signedIn ? null : loginHref}
                />
              ))
            )}
          </div>
          <aside className="cap-stack" data-gap="7">
            {viewer.isOwner ? null : (
              <>
                <Membership page={page} loginHref={signedIn ? null : loginHref} />
                <Support page={page} loginHref={signedIn ? null : loginHref} />
              </>
            )}
            {page.reads.length > 0 ? (
              <section className="cap-stack" data-gap="4">
                <h2 className="cap-title" data-size="4">
                  Read it with {name}
                </h2>
                {page.reads.map((read) => (
                  <ReadRow key={read.id} read={read} />
                ))}
              </section>
            ) : null}
            <Recommends page={page} />
            <SafetyActions
              person={writer}
              targetType="read"
              targetId={page.id}
              onBlocked={() => void navigate("/writers")}
            />
          </aside>
        </div>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };

export { ErrorBoundary } from "~/components/route-error";
