import { useListPage, useReaction } from "@foxing/client";
import { createDb, views } from "@foxing/core";
import { LikeButton } from "capsomer/react/like-button";
import likeButtonCss from "capsomer/like-button.css?url";
import { ButtonLink, Link } from "capsomer/react/link";
import { PageShell } from "~/components/page-shell";
import { AddBookToList } from "~/components/social/add-book-to-list";
import { RemoveBookButton } from "~/components/social/remove-book-button";
import { SafetyActions } from "~/components/social/safety-actions";
import { Avatar, Container, EmptyState } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { sessionUserFromRequest } from "~/lib/auth.server";
import { buildMeta, noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/list-detail";
import { listText } from "capsomer/behavior/hooks";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const user = await sessionUserFromRequest(request, env);
  const viewerId = user?.id ?? null;
  const page = await views.listPage(createDb(env.DB), params.id, viewerId);
  if (!page) throw new Response("Not found", { status: 404 });
  return { page, signedIn: !!viewerId };
}

export function meta({ loaderData: data, location }: Route.MetaArgs) {
  if (!data) return noindexPageMeta("List | Foxing");
  const { list, owner, books } = data.page;
  const by = owner ? (owner.displayName ?? owner.username) : null;
  const titles = books.flatMap((b) => (b.book ? [b.book.title] : [])).slice(0, 3);
  return buildMeta({
    title: list.title,
    description:
      list.description ??
      `A reading list${by ? ` by ${by}` : ""} on Foxing: ${books.length} ${books.length === 1 ? "book" : "books"}${
        titles.length ? `, including ${listText(titles)}` : ""
      }.`,
    pathname: location.pathname,
    noindex: !list.isPublic,
    pageType: "CollectionPage",
  });
}

export default function ListDetail({ loaderData }: Route.ComponentProps) {
  const { signedIn } = loaderData;
  const { list, owner, isOwner, likeCount, liked, books } = useListPage(
    loaderData.page.list.id,
    loaderData.page,
  ).data;
  const like = useReaction();

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <header className="cap-stack">
          <div className="cap-spread" data-gap="5" data-align="start">
            <div className="cap-stack" data-gap="3" data-align="start">
              <h1 className="cap-title" data-size="1">
                {list.title}
              </h1>
              {owner ? (
                <Link to={`/u/${owner.username}`} className="fx-ui-muted fx-list-detail-link">
                  <Avatar
                    src={owner.avatarUrl}
                    name={owner.displayName ?? owner.username}
                    size="sm"
                  />
                  {owner.displayName ?? owner.username}
                </Link>
              ) : null}
            </div>
            <div className="cap-cluster" data-gap="4">
              <link rel="stylesheet" href={likeButtonCss} precedence="default" />
              <LikeButton
                liked={liked}
                count={likeCount}
                label={list.title}
                onChange={(on) => like.fire({ targetType: "reading_list", targetId: list.id, on })}
                pending={like.pending}
                disabled={!signedIn}
                error={like.error}
              />
              {isOwner ? <ButtonLink to={`/lists/${list.id}/edit`}>Edit</ButtonLink> : null}
              <SafetyActions person={owner} targetType="reader_list" targetId={list.id} />
            </div>
          </div>
          {list.description ? <p className="fx-list-detail-text">{list.description}</p> : null}
        </header>

        {isOwner ? <AddBookToList listId={list.id} /> : null}

        {books.length === 0 ? (
          <EmptyState title="No books yet" />
        ) : (
          <ol className="cap-stack" data-gap="4">
            {books.map((entry, i) => (
              <li key={entry.bookId} className="cap-card fx-between fx-list-detail-card">
                <div className="fx-list-detail-row">
                  <span className="fx-mono-body-dim">{i + 1}</span>
                  <div className="cap-stack cap-shrink" data-gap="2">
                    <div>
                      {entry.book ? (
                        <Link to={`/books/${entry.book.slug}`} className="fx-list-detail-link-2">
                          {entry.book.title}
                        </Link>
                      ) : (
                        <span className="fx-list-detail-title">Unavailable book</span>
                      )}
                      {entry.book ? (
                        <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
                          {entry.book.author}
                        </p>
                      ) : null}
                    </div>
                    {entry.note ? <p className="fx-prose-muted">{entry.note}</p> : null}
                  </div>
                </div>
                {isOwner ? (
                  <RemoveBookButton
                    listId={list.id}
                    bookId={entry.bookId}
                    title={entry.book?.title ?? "unavailable book"}
                  />
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </Container>
    </PageShell>
  );
}

export { ErrorBoundary } from "~/components/route-error";
