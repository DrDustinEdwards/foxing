import { useState } from "react";
import {
  useConfirmAdult,
  useJoinByCode,
  useJoinRead,
  useReadLive,
  useReadPage,
  useSeatCheckout,
} from "@foxing/client";
import { views } from "@foxing/core";
import type { ReadPageChapter, ReadPublicPage, ReadSeatPage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { redirect } from "react-router";
import { Time } from "capsomer/react/time";
import { PageShell } from "~/components/page-shell";
import { Leave, Members } from "~/components/reads/members";
import { PollsSection } from "~/components/reads/polls";
import { MeetingsSection } from "~/components/reads/read-talk";
import { SignInToJoin, useJoinAsksForm, Welcome } from "~/components/reads/join-asks";
import { Ratings } from "~/components/reads/ratings";
import { ThreadsSection } from "~/components/reads/threads";
import { Container, FormError } from "~/components/ui";
import { affiliateConfig } from "~/lib/loader.server";
import { openPage } from "~/lib/profile.server";
import { signInFrom } from "~/lib/sign-in-path";
import { pageBilling } from "~/lib/reads.server";
import { personName, priceWords, readLine } from "@foxing/client/read-words";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/read-detail";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { env, db, reader, userId, url } = await openPage(context, request);
  // A link-only read opens to a person without a seat only with its code.
  const code = url.searchParams.get("code") ?? undefined;
  const page = await views.readPage(db, params.slug, userId, {
    code,
    billing: pageBilling(env, db),
    affiliate: affiliateConfig(env),
  });
  // Signed out, only a listed read opens; anything else asks for the sign-in first, as every read page once did.
  if (!reader) {
    if (page?.read.visibility !== "public") throw redirect(signInFrom(request));
    return { page, code, adult: false, signIn: signInFrom(request) };
  }
  if (!page) {
    // A book club's page is at its own address.
    const at = await views.pageKind(db, params.slug, reader.user.id);
    if (at?.kind === "club") throw redirect(`/clubs/${at.slug}${url.search}`);
    throw new Response("Not found", { status: 404 });
  }
  return { page, code, adult: !!reader.profile.adultConfirmedAt, signIn: null };
}

// Anyone may open a listed read; search engines are let into book clubs only.
export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(`${loaderData?.page.read.title ?? "Read"} | Foxing`);
}

const WAITING: Partial<Record<NonNullable<ReadPublicPage["seat"]>["status"], string>> = {
  requested: "You asked to join. The leader has not answered yet.",
  waitlisted: "You are on the waiting list.",
  banned: "You cannot join this read.",
};

type JoinProps = { page: ReadPublicPage; code?: string; adult: boolean };

/**
 * Joining: straight in when the read is free, by way of the leader when it asks first, and on to payment when a seat
 * has a price. A read for adults, like a paid seat, first asks the reader to say they are 18 or over.
 */
function Join({ page, code, adult }: JoinProps) {
  const { read, seat } = page;
  const [confirmed, setConfirmed] = useState(adult);
  const confirmAdult = useConfirmAdult();
  const join = useJoinRead();
  const byCode = useJoinByCode();
  const checkout = useSeatCheckout(read.id);
  const pending = join.pending || byCode.pending || checkout.pending;
  const asks = useJoinAsksForm(read.id, code);

  async function pay() {
    const order = await checkout.run({ code });
    if (order) window.location.assign(order.url);
  }
  async function take() {
    const joined = code
      ? await byCode.run({ code, ...asks.input })
      : await join.run({ readId: read.id, ...asks.input });
    if (joined?.seat.status === "pending_payment") await pay();
  }

  const waiting = seat ? WAITING[seat.status] : undefined;
  if (waiting) return <p className="cap-text">{waiting}</p>;
  if (
    !read.canJoin &&
    !read.full &&
    seat?.status !== "invited" &&
    seat?.status !== "pending_payment"
  )
    return <p className="cap-text">This read is not taking new readers.</p>;
  const unpaid = seat?.status === "pending_payment";
  if ((read.adultsOnly || (read.price && read.price.kind !== "group")) && !confirmed)
    return (
      <div className="cap-stack" data-gap="3" data-align="start">
        <p className="cap-text">
          {read.adultsOnly
            ? "This read is for adults."
            : "Paying for a seat needs you to be 18 or over."}
        </p>
        <button
          type="button"
          className="cap-btn"
          disabled={confirmAdult.pending}
          onClick={() => void confirmAdult.run().then((done) => done && setConfirmed(true))}
        >
          I am 18 or over
        </button>
        <FormError error={confirmAdult.error} />
      </div>
    );
  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      {unpaid ? null : asks.fields}
      <button
        type="button"
        className="cap-btn"
        data-variant="primary"
        disabled={pending || (!unpaid && !asks.ready)}
        onClick={() => void (unpaid ? pay() : take())}
      >
        {unpaid
          ? `Pay for your seat (${priceWords(read.price)})`
          : seat?.status === "invited"
            ? "Accept the invitation"
            : read.full
              ? "Join the waiting list"
              : page.memberApproval
                ? "Ask to join"
                : read.price
                  ? `Join (${priceWords(read.price)})`
                  : "Join this read"}
      </button>
      {read.full && !unpaid ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          Every seat is taken. You are told when one is yours.
        </p>
      ) : null}
      <FormError error={join.error ?? byCode.error ?? checkout.error} />
    </div>
  );
}

function PublicRead({ signIn, ...props }: JoinProps & { signIn: string | null }) {
  const { page } = props;
  return (
    <>
      {signIn ? <SignInToJoin href={signIn} /> : <Join {...props} />}
      {page.buys.length > 0 ? (
        <p className="cap-text" data-size="small" data-face="ui">
          Get the book:{" "}
          {page.buys.map((b, i) => (
            <span key={b.url}>
              {i > 0 ? " · " : ""}
              <a href={b.url} rel={b.sponsored ? "sponsored noopener" : "noopener"}>
                {b.label}
              </a>
            </span>
          ))}
        </p>
      ) : null}
      <section className="cap-stack" data-gap="4">
        <h2 className="cap-title" data-size="3">
          Chapters
        </h2>
        <ol className="cap-stack" data-gap="2">
          {page.chapters.map((c) => (
            <li key={c.chapterId} className="fx-club-schedule-card-4">
              <span className="cap-text">{c.title}</span>
              {c.opensAt ? (
                <span className="fx-club-schedule-caps">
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
    <li className="fx-club-schedule-card-4">
      {chapter.isOpen ? (
        <Link to={`/reads/${slug}/chapters/${chapter.chapterId}`}>{chapter.title}</Link>
      ) : (
        <span className="cap-text" data-tone="dim">
          {chapter.title}
        </span>
      )}
      <span className="fx-club-schedule-caps">
        {state}
        {chapter.isOpen ? ` · ${chapter.finishedCount} of ${seats} finished` : ""}
        {chapter.waiting > 0
          ? ` · ${chapter.waiting} ${chapter.waiting === 1 ? "comment" : "comments"} waiting`
          : ""}
      </span>
    </li>
  );
}

function SeatRead({ page }: { page: ReadSeatPage }) {
  const { read, seat, chapters } = page;
  const slug = read.slug ?? read.id;
  const leads = page.leading !== null;
  // A mute that has run out still comes with its past time.
  const [now] = useState(() => Date.now());
  const canWrite = read.state !== "cancelled" && (seat.mutedUntil ?? 0) <= now; // codespell:ignore
  const { presence, connected } = useReadLive(read.id);

  return (
    <>
      <Welcome id={read.id} joinedAt={seat.joinedAt} />
      <p className="cap-text" data-size="small" data-face="ui">
        {read.book ? (
          <Link to={`/read/${read.book.slug}?read=${read.id}`}>Open the book</Link>
        ) : null}
        {leads ? (
          <>
            {read.book ? " · " : ""}
            <Link to={`/reads/${slug}/lead`}>Lead this read</Link>
          </>
        ) : null}
        {connected ? (
          <span className="fx-club-detail-label">
            <span aria-hidden="true" className="fx-club-detail-label-2" />
            <span aria-live="polite">{presence.length} here now</span>
          </span>
        ) : null}
      </p>
      {seat.status === "past_due" ? (
        <p className="cap-text" data-tone="crit" role="status">
          Your last payment for this seat did not go through. Your seat is kept while it is tried
          again.
        </p>
      ) : null}

      <div className="fx-club-detail-grid">
        <div className="cap-stack" data-gap="7">
          <section className="cap-stack" data-gap="4">
            <div className="cap-spread" data-gap="4" data-align="center">
              <h2 className="cap-title" data-size="3">
                Chapters
              </h2>
              {page.streak ? (
                <span className="fx-club-schedule-caps">{page.streak} in a row on time</span>
              ) : null}
            </div>
            {chapters.length === 0 ? (
              <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                No chapters are set yet.
              </p>
            ) : (
              <ol className="cap-stack" data-gap="2" data-testid="read-chapters">
                {chapters.map((c) => (
                  <ChapterRow key={c.chapterId} slug={slug} chapter={c} seats={read.seatsTaken} />
                ))}
              </ol>
            )}
          </section>
          <ThreadsSection
            readId={read.id}
            base={`/reads/${slug}`}
            threads={page.threads}
            canWrite={canWrite}
            leads={leads}
          />
          <PollsSection readId={read.id} polls={page.polls} leads={leads} />
        </div>
        <aside className="cap-stack" data-gap="7">
          <MeetingsSection readId={read.id} meetings={page.meetings} leads={leads} />
          <Members readId={read.id} title="Readers" />
          <Ratings readId={read.id} />
          {seat.role === "owner" ? null : (
            <Leave
              readId={read.id}
              label="Leave this read"
              // The page is asked for again from the server: a listed read shows its public page, a link-only one is not found.
              onLeft={() => window.location.reload()}
            />
          )}
        </aside>
      </div>
    </>
  );
}

export default function ReadDetail({ loaderData, params }: Route.ComponentProps) {
  const page = useReadPage(params.slug, loaderData.page, loaderData.code).data;
  const { read } = page;

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="3">
          <h1 className="cap-title" data-size="1">
            {read.title}
          </h1>
          {read.book ? (
            <p className="cap-text">
              {/* A writer's release has no catalog page: its name opens the book. */}
              <Link
                to={
                  read.book.slug.includes("_")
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
              <Link to={`/clubs/${read.club.slug ?? read.club.id}`}>{read.club.name}</Link>
            </p>
          ) : null}
          {read.about ? <p className="fx-club-detail-text">{read.about}</p> : null}
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            {readLine(read)}
          </p>
          {read.leader ? (
            <p className="cap-text" data-size="small" data-face="ui">
              <Link to={`/u/${read.leader.username}`}>About {personName(read.leader)}</Link>
            </p>
          ) : null}
        </div>
        {page.view === "seat" ? (
          <SeatRead page={page} />
        ) : (
          <PublicRead {...loaderData} page={page} />
        )}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };

export { ErrorBoundary } from "~/components/route-error";
