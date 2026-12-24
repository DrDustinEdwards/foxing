import { logEvent } from "@dustinedwards/site-runtime/log";
import { useMutedUntil } from "@foxing/client/book-clubs";
import { useReadLive, useReadPage } from "@foxing/client";
import { catalogRepo, type Db, views } from "@foxing/core";
import type {
  ReadPageChapter,
  ReadPublicPage,
  ReadSeatPage,
} from "@foxing/types";
import { Link } from "capsomer/react/link";
import { redirect } from "react-router";
import { Time } from "capsomer/react/time";
import { BuyLinks } from "~/components/clubs/club-links";
import { PaidNote } from "~/components/reads/paid-note";
import { PageShell } from "~/components/page-shell";
import { Join } from "~/components/reads/join";
import { Bell, Leave, Members } from "~/components/reads/members";
import { PollsSection } from "~/components/reads/polls";
import { MeetingsSection } from "~/components/reads/meetings";
import { SignInToJoin, Welcome } from "~/components/reads/join-asks";
import { Ratings } from "~/components/reads/ratings";
import { Muted } from "~/components/reads/posts";
import { ThreadsSection } from "~/components/reads/threads";
import { Container } from "~/components/ui";
import {
  NextMeeting,
  WhereEveryoneIs,
} from "~/components/reads/where-everyone";
import { bodyBars } from "~/lib/tonight.server";
import { affiliateConfig } from "~/lib/loader.server";
import { openPage } from "~/lib/profile.server";
import { signInFrom } from "~/lib/sign-in-path";
import { pageBilling } from "~/lib/reads.server";
import { opensInReader } from "@foxing/client/book-links";
import { personName, readLine } from "@foxing/client/read-words";
import { chapterLine } from "@foxing/client/talk-words";
import { noindexPageMeta } from "~/lib/seo";
import { UpdateCard } from "~/components/update-card";
import type { Route } from "./+types/read-detail";
import "~/styles/clubs.css";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  // A link-only read opens to a person without a seat only with its code.
  const { env, db, reader, userId, url, code } = await openPage(
    context,
    request,
  );
  const page = await views.readPage(db, params.slug, userId, {
    code,
    billing: pageBilling(env, db),
    affiliate: affiliateConfig(env),
  });
  // Signed out, only a listed read opens; anything else asks for the sign-in first.
  if (!reader) {
    if (page?.read.visibility !== "public") throw redirect(signInFrom(request));
    return {
      page,
      code,
      adult: false,
      signIn: signInFrom(request),
      viewerId: "",
      minutes: {},
    };
  }
  if (!page) {
    // A book club's page is at its own address.
    const at = await views.pageKind(db, params.slug, reader.user.id);
    if (at?.kind === "club") throw redirect(`/clubs/${at.slug}${url.search}`);
    if (at?.kind === "writer") throw redirect(`/writers/${at.slug}`);
    throw new Response("Not found", { status: 404 });
  }
  return {
    page,
    code,
    adult: !!reader.profile.adultConfirmedAt,
    minutes: await chapterMinutes(
      db,
      env.MEDIA,
      reader.user.id,
      page.read.book?.id,
    ),
    signIn: null,
    viewerId: reader.user.id,
  };
}

/** Each chapter's reading time, for the bars; none where the reader may not hold the book or it has no text. */
async function chapterMinutes(
  db: Db,
  bucket: R2Bucket | undefined,
  viewerId: string,
  bookId: string | undefined,
): Promise<Record<string, number>> {
  if (!bookId) return {};
  try {
    const book = await catalogRepo.getBookById(db, bookId, viewerId);
    const bars = book ? await bodyBars(db, bucket, viewerId, book) : [];
    return Object.fromEntries(
      bars.flatMap((b) => (b.minutes ? [[b.id, b.minutes]] : [])),
    );
  } catch (error) {
    logEvent("read_minutes_failed", { bookId, error }, { level: "error" });
    return {};
  }
}

// Anyone may open a listed read; search engines are let into book clubs only.
export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(`${loaderData?.page.read.title ?? "Read"} | Foxing`);
}

type PublicProps = { page: ReadPublicPage; code?: string; adult: boolean };

function PublicRead({
  page,
  code,
  adult,
  signIn,
}: PublicProps & { signIn: string | null }) {
  return (
    <>
      {signIn ? (
        <SignInToJoin href={signIn} />
      ) : (
        <Join
          id={page.read.id}
          what="read"
          price={page.read.price}
          adultsOnly={page.read.adultsOnly}
          canJoin={page.read.canJoin}
          full={page.read.full}
          memberApproval={page.memberApproval}
          seat={page.seat}
          code={code}
          adult={adult}
        />
      )}
      {page.buys.length > 0 ? (
        <p className="cap-text" data-size="small" data-face="ui">
          Get the book: <BuyLinks links={page.buys} />
        </p>
      ) : null}
      <section className="cap-stack" data-gap="4">
        <h2 className="cap-title" data-size="3">
          Chapters
        </h2>
        <ol className="cap-stack" data-gap="2">
          {page.chapters.map((c) => (
            <li
              key={c.chapterId}
              className="fx-between fx-club-schedule-card-4"
            >
              <span className="cap-text">{c.title}</span>
              {c.opensAt ? (
                <span className="fx-caps-wide">
                  <Time at={c.opensAt} format="date" />
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

function ChapterRow({
  slug,
  chapter,
  seats,
}: {
  slug: string;
  chapter: ReadPageChapter;
  seats: number;
}) {
  const group = chapterLine(chapter, seats);
  const state = chapter.finishedAt ? (
    "Finished"
  ) : chapter.isOpen ? (
    "Open"
  ) : chapter.opensAt ? (
    <Time at={chapter.opensAt} format="date" />
  ) : (
    "No date yet"
  );
  return (
    <li className="fx-between fx-club-schedule-card-4">
      {chapter.isOpen ? (
        <Link to={`/reads/${slug}/chapters/${chapter.chapterId}`}>
          {chapter.title}
        </Link>
      ) : (
        <span className="cap-text" data-tone="dim">
          {chapter.title}
        </span>
      )}
      <span className="fx-caps-wide">
        {state}
        {group ? ` · ${group}` : ""}
      </span>
    </li>
  );
}

function SeatRead({
  page,
  viewerId,
  minutes,
}: {
  page: ReadSeatPage;
  viewerId: string;
  minutes: Record<string, number>;
}) {
  const { read, seat, chapters } = page;
  const slug = read.slug ?? read.id;
  const leads = page.leading !== null;
  const mutedUntil = useMutedUntil(seat);
  const canWrite = read.state !== "cancelled" && mutedUntil === null; // codespell:ignore
  const { others, connected } = useReadLive(read.id);

  return (
    <>
      <Welcome id={read.id} joinedAt={seat.joinedAt} />
      <Muted until={mutedUntil} />
      <p className="cap-text" data-size="small" data-face="ui">
        {read.book ? (
          <Link to={`/read/${read.book.slug}?read=${read.id}`}>
            Open the book
          </Link>
        ) : null}
        {read.book ? (
          <>
            {" · "}
            <Link to={`/reads/${slug}/keepsake`}>
              Our copy, with everyone's notes
            </Link>
          </>
        ) : null}
        {leads ? (
          <>
            {read.book ? " · " : ""}
            <Link to={`/reads/${slug}/lead`}>Lead this read</Link>
          </>
        ) : null}
        {connected && others > 0 ? (
          <span className="fx-club-detail-label">
            <span aria-hidden="true" className="fx-club-detail-label-2" />
            <span aria-live="polite">
              {others === 1 ? "1 other person" : `${others} others`} here now
            </span>
          </span>
        ) : null}
      </p>
      {seat.status === "past_due" ? <UpdateCard what="this seat" /> : null}

      <NextMeeting
        meetings={page.meetings}
        coverUrl={read.coverUrl ?? read.book?.coverUrl ?? null}
        owner={seat.role === "owner"}
      />

      <div className="fx-club-detail-grid">
        <div className="cap-stack" data-gap="7">
          <WhereEveryoneIs
            readId={read.id}
            slug={slug}
            chapters={chapters}
            minutes={minutes}
          />
          <section className="cap-stack" data-gap="4">
            <div className="cap-spread" data-gap="4" data-align="center">
              <h2 className="cap-title" data-size="3">
                Chapters
              </h2>
              {page.streak ? (
                <span className="fx-caps-wide">
                  {page.streak} in a row on time
                </span>
              ) : null}
            </div>
            {chapters.length === 0 ? (
              <p
                className="cap-text"
                data-size="small"
                data-tone="dim"
                data-face="ui"
              >
                No chapters are set yet.
              </p>
            ) : (
              <ol
                className="cap-stack"
                data-gap="2"
                data-testid="read-chapters"
              >
                {chapters.map((c) => (
                  <ChapterRow
                    key={c.chapterId}
                    slug={slug}
                    chapter={c}
                    seats={read.seatsTaken}
                  />
                ))}
              </ol>
            )}
          </section>
          <ThreadsSection
            readId={read.id}
            base={`/reads/${slug}`}
            threads={page.threads}
            nextCursor={page.nextCursor}
            canWrite={canWrite}
            leads={leads}
          />
          <PollsSection readId={read.id} polls={page.polls} leads={leads} />
        </div>
        <aside className="cap-stack" data-gap="7">
          <MeetingsSection
            base={`/reads/${slug}`}
            readId={read.id}
            meetings={page.meetings}
            leads={leads}
            privateRoom={read.visibility === "private"}
            viewerId={viewerId}
            sets={leads}
            owner={seat.role === "owner"}
          />
          <Members readId={read.id} title="Readers" />
          <Ratings readId={read.id} />
          <Bell readId={read.id} notify={seat.notify} />
          {seat.role === "owner" ? null : (
            <Leave
              readId={read.id}
              label="Leave this read"
              order={seat.order}
              // The page is asked for again from the server: a listed read shows its public page, a link-only one is not found.
              onLeft={() => window.location.reload()}
            />
          )}
        </aside>
      </div>
    </>
  );
}

export default function ReadDetail({
  loaderData,
  params,
}: Route.ComponentProps) {
  const page = useReadPage(params.slug, loaderData.page, loaderData.code).data;
  const { read } = page;

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <PaidNote />
        <div className="cap-stack" data-gap="3">
          <h1 className="fx-head" data-size="poster">
            {read.title}
          </h1>
          {read.book ? (
            <p className="cap-text">
              {/* A writer's release has no catalog page: its name opens the book. */}
              <Link
                to={
                  opensInReader(read.book.slug)
                    ? `/read/${read.book.slug}?read=${read.id}`
                    : `/books/${read.book.slug}`
                }
              >
                {read.book.title}
              </Link>
              <span data-tone="dim"> by {read.book.author}</span>
            </p>
          ) : null}
          {read.club ? (
            <p className="cap-text" data-size="small" data-face="ui">
              A read of the book club{" "}
              <Link to={`/clubs/${read.club.slug ?? read.club.id}`}>
                {read.club.name}
              </Link>
            </p>
          ) : null}
          {read.about ? (
            <p className="fx-club-detail-text">{read.about}</p>
          ) : null}
          <p
            className="cap-text"
            data-size="small"
            data-tone="dim"
            data-face="ui"
          >
            {readLine(read)}
          </p>
          {read.leader ? (
            <p className="cap-text" data-size="small" data-face="ui">
              <Link to={`/u/${read.leader.username}`}>
                About {personName(read.leader)}
              </Link>
            </p>
          ) : null}
        </div>
        {page.view === "seat" ? (
          <SeatRead
            page={page}
            viewerId={loaderData.viewerId}
            minutes={loaderData.minutes}
          />
        ) : (
          <PublicRead {...loaderData} page={page} />
        )}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
