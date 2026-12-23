import { usePinThread, useReadLive, useRemoveThread, useThreadPage } from "@foxing/client";
import { readTalk } from "@foxing/core";
import { Link } from "capsomer/react/link";
import type { ReadRef } from "@foxing/types";
import { redirect, useNavigate } from "react-router";
import { PageShell } from "~/components/page-shell";
import { Posts } from "~/components/reads/posts";
import { SafetyActions } from "~/components/social/safety-actions";
import { Container, FormError } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { gated, seatViewer } from "~/lib/read-talk.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/read-thread";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, viewerId, leads } = await seatViewer(context.get(cloudflareContext).env, request);
  const page = await gated(() => readTalk.threadPage(db, viewerId, params.threadId));
  // One address a thread: a link that names only the thread, or an old slug, lands on it.
  const at = `${homeOf(page.read)}/t/${page.thread.id}`;
  // A move within the site asks for the same address with ".data" on its end.
  if (new URL(request.url).pathname.replace(/\.data$/, "") !== at) throw redirect(at);
  return { page, viewerId, leads: await leads(page.read.id) };
}

const homeOf = (read: ReadRef) =>
  read.bookSlug ? `/books/${read.bookSlug}/talk` : `/reads/${read.slug ?? read.id}`;

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(`${loaderData?.page.thread.title ?? "Thread"} | Foxing`);
}

export default function ReadThread({ loaderData, params }: Route.ComponentProps) {
  const { viewerId, leads } = loaderData;
  const page = useThreadPage(params.threadId, loaderData.page).data;
  const { read, thread } = page;
  const at = { readId: read.id, threadId: thread.id };
  const home = homeOf(read);
  const navigate = useNavigate();
  // A thread that is gone for you (taken down, or started by someone you blocked) leaves you at the read, or the book's talk page.
  const leave = () => void navigate(home);
  const remove = useRemoveThread();
  const pin = usePinThread();
  const own = thread.author?.id === viewerId;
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
          <h1 className="fx-club-thread-title">{thread.title}</h1>
          <div className="cap-cluster" data-gap="4">
            {leads ? (
              <button
                type="button"
                className="fx-club-sections-btn"
                disabled={pin.pending}
                onClick={() => pin.fire({ ...at, on: !thread.isPinned })}
              >
                {thread.isPinned ? "Unpin" : "Pin"}
              </button>
            ) : null}
            {/* A chapter's own thread is nobody's to take down. */}
            {!thread.chapterId && (leads || (own && !thread.ofMeeting)) ? (
              <button
                type="button"
                className="fx-club-sections-btn"
                disabled={remove.pending}
                onClick={() => void remove.run(at).then((done) => done && leave())}
              >
                {own ? "Delete thread" : "Take down thread"}
              </button>
            ) : null}
            <SafetyActions
              person={thread.author}
              targetType="club_thread"
              targetId={thread.id}
              onBlocked={leave}
            />
          </div>
          <FormError error={remove.error ?? pin.error} />
        </div>
        <Posts
          page={page}
          viewerId={viewerId}
          leads={leads}
          onBlocked={(authorId) => authorId === thread.author?.id && leave()}
        />
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };

export { ErrorBoundary } from "~/components/route-error";
