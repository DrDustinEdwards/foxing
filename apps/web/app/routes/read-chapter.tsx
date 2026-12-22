import {
  useChapterNotes,
  useChapterPage,
  useFinishChapter,
  useReadLive,
  useRevealChapter,
} from "@foxing/client";
import { views } from "@foxing/core";
import type { ChapterPage } from "@foxing/types";
import { ButtonLink, Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { PageShell } from "~/components/page-shell";
import { NoteList, type NotePlace } from "~/components/reads/chapter-notes";
import { Posts } from "~/components/reads/posts";
import { Container, EmptyState, FormError } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { gated, seatViewer } from "~/lib/read-talk.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/read-chapter";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, viewerId, leads } = await seatViewer(context.get(cloudflareContext).env, request);
  const page = await gated(
    () => views.chapterPage(db, viewerId, params.slug, params.chapterId),
    // A chapter on a writer's page has no page of its own: it opens in the reader.
    () => views.writerChapterPath(db, params.slug, params.chapterId),
  );
  return { page, viewerId, leads: await leads(page.read.id) };
}

export function meta({ loaderData }: Route.MetaArgs) {
  const page = loaderData?.page;
  return noindexPageMeta(page ? `${page.chapter.title} · ${page.read.title} | Foxing` : "Foxing");
}

/** The group's talk, held back until the reader has finished the chapter or asks for it. */
function HeldBack({ page }: { page: ChapterPage }) {
  const at = { readId: page.read.id, chapterId: page.chapter.chapterId };
  const finish = useFinishChapter();
  const reveal = useRevealChapter();
  const pending = finish.pending || reveal.pending;
  return (
    <EmptyState title="The group's notes and talk open when you finish this chapter.">
      <div className="cap-cluster" data-gap="4">
        <button
          type="button"
          className="cap-btn"
          data-variant="primary"
          disabled={pending}
          onClick={() => finish.fire({ bookId: page.read.book.id, chapterId: at.chapterId })}
        >
          I have finished it
        </button>
        <button
          type="button"
          className="cap-btn"
          disabled={pending}
          onClick={() => reveal.fire(at)}
        >
          Show me anyway
        </button>
      </div>
      <FormError error={finish.error ?? reveal.error} />
    </EmptyState>
  );
}

function GroupTalk({ page, place }: { page: ChapterPage; place: NotePlace }) {
  const first = page.groupNotes;
  const more = useChapterNotes(place.readId, place.chapterId, first?.nextCursor ?? null);
  if (!first || !page.thread) return <HeldBack page={page} />;
  const notes = [...first.notes, ...(more.data?.pages.flatMap((p) => p.notes) ?? [])];
  return (
    <>
      <section className="cap-stack" data-gap="4">
        <h2 className="cap-title" data-size="3">
          The group's notes
        </h2>
        <NoteList
          notes={notes}
          place={place}
          empty="Nobody has shared a note on this chapter yet."
        />
        {more.hasNextPage ? (
          <button
            type="button"
            className="cap-btn"
            disabled={more.isFetchingNextPage}
            onClick={() => void more.fetchNextPage()}
          >
            More notes
          </button>
        ) : null}
      </section>
      <section className="cap-stack" data-gap="4">
        <h2 className="cap-title" data-size="3">
          Talk about this chapter
        </h2>
        <Posts page={page.thread} viewerId={place.viewerId} leads={place.leads} />
      </section>
    </>
  );
}

export default function ReadChapter({ loaderData }: Route.ComponentProps) {
  const { viewerId, leads } = loaderData;
  const page = useChapterPage(
    loaderData.page.read.id,
    loaderData.page.chapter.chapterId,
    loaderData.page,
  ).data;
  const { read, chapter } = page;
  const home = `/reads/${read.slug ?? read.id}`;
  const to = (chapterId: string) => `${home}/chapters/${chapterId}`;
  const place: NotePlace = {
    readId: read.id,
    bookId: read.book.id,
    chapterId: chapter.chapterId,
    viewerId,
    leads,
    canReply: chapter.gate.group && chapter.gate.write,
  };
  // Shared notes are in the lists below; here are the ones only this reader sees.
  const own = page.mine.filter((n) => n.visibility === "private" && n.type !== "bookmark");
  useReadLive(read.id);

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="4">
          <p>
            <Link to={home} className="fx-club-thread-link">
              &larr; {read.title}
            </Link>
          </p>
          <h1 className="fx-club-thread-title">{chapter.title}</h1>
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            {chapter.finishedAt ? (
              "You have finished this chapter."
            ) : chapter.isOpen ? (
              "Open"
            ) : chapter.opensAt ? (
              <>
                Opens <Time at={chapter.opensAt} format="exact" />
              </>
            ) : (
              "No date yet"
            )}
          </p>
          <nav className="cap-cluster" data-gap="5" aria-label="Chapters">
            {page.previousChapterId ? <Link to={to(page.previousChapterId)}>Previous</Link> : null}
            {page.nextChapterId ? <Link to={to(page.nextChapterId)}>Next</Link> : null}
          </nav>
        </div>

        {chapter.gate.guidance ? (
          <>
            {page.intro ? (
              <section className="cap-stack" data-gap="3">
                <h2 className="cap-title" data-size="3">
                  From the leader
                </h2>
                <p className="fx-club-detail-text">{page.intro}</p>
              </section>
            ) : null}
            {read.bookKind === "listing" ? null : (
              <p>
                <ButtonLink to={`/read/${read.book.slug}?read=${read.id}`} variant="primary">
                  Read the chapter
                </ButtonLink>
              </p>
            )}
            {page.leaderNotes && page.leaderNotes.length > 0 ? (
              <section className="cap-stack" data-gap="4">
                <h2 className="cap-title" data-size="3">
                  The leader's notes
                </h2>
                <NoteList notes={page.leaderNotes} place={place} empty="" />
              </section>
            ) : null}
            <GroupTalk page={page} place={place} />
            {own.length > 0 ? (
              <section className="cap-stack" data-gap="4">
                <h2 className="cap-title" data-size="3">
                  Your own notes
                </h2>
                <NoteList notes={own} place={{ ...place, canReply: false }} empty="" />
              </section>
            ) : null}
          </>
        ) : (
          <EmptyState title="This chapter has not opened yet." />
        )}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };

export { ErrorBoundary } from "~/components/route-error";
