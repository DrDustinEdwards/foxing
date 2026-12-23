import { useConfirmAdult, useJoinByCode, useJoinRead, useReadLive } from "@foxing/client";
import { useBookClubPage } from "@foxing/client/book-clubs";
import { personName } from "@foxing/client/read-words";
import { views } from "@foxing/core";
import { GENRES } from "@foxing/types";
import type { BookClubMemberPage, BookClubPublicPage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { useState } from "react";
import { redirect, useNavigate } from "react-router";
import { ClubLead, PickBook } from "~/components/clubs/club-lead";
import { ClubRecord, ClubWantList } from "~/components/clubs/club-shelf";
import { PageShell } from "~/components/page-shell";
import { SignInToJoin, useJoinAsksForm, Welcome } from "~/components/reads/join-asks";
import { Leave, Members } from "~/components/reads/members";
import { ReadRow } from "~/components/reads/read-row";
import { PollsSection } from "~/components/reads/polls";
import { MeetingsSection } from "~/components/reads/read-talk";
import { ThreadsSection } from "~/components/reads/threads";
import { Container, FormError } from "~/components/ui";
import { openPage } from "~/lib/profile.server";
import { signInFrom } from "~/lib/sign-in-path";
import { buildMeta, noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/club-detail";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, reader, userId, url } = await openPage(context, request);
  // A link-only club opens to a person who is not in it only with its code.
  const code = url.searchParams.get("code") ?? undefined;
  const page = await views.bookClubPage(db, params.slug, userId, code);
  // Signed out, only a listed club opens; anything else asks for the sign-in first, as every club page once did.
  if (!reader) {
    if (page?.club.visibility !== "public") throw redirect(signInFrom(request));
    return { page, code, viewerId: "", adult: false, signIn: signInFrom(request) };
  }
  if (!page) {
    // An old club address whose club became a read lands on the read.
    const at = await views.pageKind(db, params.slug, reader.user.id);
    if (at?.kind === "read") throw redirect(`/reads/${at.slug}${url.search}`, 301);
    throw new Response("Not found", { status: 404 });
  }
  return {
    page,
    code,
    viewerId: reader.user.id,
    adult: !!reader.profile.adultConfirmedAt,
    signIn: null,
  };
}

/** Search engines may find a club only when anyone may open it, and never by a link that carries its code. */
export function meta({ loaderData, location }: Route.MetaArgs) {
  const club = loaderData?.page.club;
  const title = `${club?.name ?? "Book club"} | Foxing`;
  return club?.visibility === "public" && !location.search
    ? buildMeta({ title, description: club.about ?? undefined, pathname: location.pathname })
    : noindexPageMeta(title);
}

const WAITING: Partial<Record<NonNullable<BookClubPublicPage["seat"]>["status"], string>> = {
  requested: "You asked to join. The club's leader has not answered yet.",
  waitlisted: "You are on the waiting list. You are told when a place is yours.",
  banned: "You cannot join this club.",
};

type PublicProps = { page: BookClubPublicPage; code?: string; adult: boolean };

/** What anyone may see of a club: what it reads and is reading. Joining it needs an account. */
function PublicClub({ signIn, ...props }: PublicProps & { signIn: string | null }) {
  const { club } = props.page;
  const genres = GENRES.filter((g) => club.genres.includes(g.slug));
  return (
    <>
      {genres.length > 0 ? (
        <p className="cap-cluster" data-gap="2">
          {genres.map((g) => (
            <Link key={g.slug} to={`/clubs?genre=${g.slug}`} className="cap-chip">
              {g.label}
            </Link>
          ))}
        </p>
      ) : null}
      {club.reading.length === 0 ? (
        <p className="cap-text">Between books.</p>
      ) : (
        <div className="cap-stack" data-gap="3">
          {club.reading.map((r) => (
            <p key={r.id} className="cap-text">
              Reading {r.book ? <Link to={`/books/${r.book.slug}`}>{r.book.title}</Link> : r.title}
              {r.book ? ` by ${r.book.author}.` : "."}
            </p>
          ))}
        </div>
      )}
      {signIn ? <SignInToJoin href={signIn} /> : <JoinClub {...props} />}
    </>
  );
}

function JoinClub({ page, code, adult }: PublicProps) {
  const { club, seat } = page;
  const join = useJoinRead();
  const byCode = useJoinByCode();
  const asks = useJoinAsksForm(club.id, code);
  const [confirmed, setConfirmed] = useState(adult);
  const confirmAdult = useConfirmAdult();
  const waiting = seat ? WAITING[seat.status] : undefined;

  return (
    <>
      {waiting ? (
        <p className="cap-text" role="status">
          {waiting}
        </p>
      ) : club.adultsOnly && !confirmed ? (
        <div className="cap-stack" data-gap="3" data-align="start">
          <p className="cap-text">This club is for adults.</p>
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
      ) : club.canJoin || club.full || seat?.status === "invited" ? (
        <div className="cap-stack" data-gap="3" data-align="start">
          {asks.fields}
          <button
            type="button"
            className="cap-btn"
            data-variant="primary"
            disabled={join.pending || byCode.pending || !asks.ready}
            onClick={() =>
              void (code
                ? byCode.run({ code, ...asks.input })
                : join.run({ readId: club.id, ...asks.input }))
            }
          >
            {seat?.status === "invited"
              ? "Accept the invitation"
              : club.full
                ? "Join the waiting list"
                : club.memberApproval
                  ? "Ask to join"
                  : "Join this club"}
          </button>
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            Joining is free. You get a seat in what the club is reading.
          </p>
          <FormError error={join.error ?? byCode.error} />
        </div>
      ) : (
        <p className="cap-text">This club is not taking new members.</p>
      )}
    </>
  );
}

function MemberClub({ page, viewerId }: { page: BookClubMemberPage; viewerId: string }) {
  const { club, seat } = page;
  const slug = club.slug ?? club.id;
  const leads = page.leading !== null;
  // A mute that has run out still comes with its past time.
  const [now] = useState(() => Date.now());
  const canWrite = (seat.mutedUntil ?? 0) <= now;
  const navigate = useNavigate();
  useReadLive(club.id);

  return (
    <>
      <Welcome id={club.id} joinedAt={seat.joinedAt} />
      <div className="fx-club-detail-grid">
        <div className="cap-stack" data-gap="7">
          <section className="cap-stack" data-gap="4">
            <h2 className="cap-title" data-size="3">
              Reading now
            </h2>
            {club.reading.length === 0 ? (
              <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                {leads
                  ? "The club is between books."
                  : "The club is between books. Its leader picks the next one."}
              </p>
            ) : (
              <div className="cap-stack" data-gap="3">
                {club.reading.map((r) => (
                  <ReadRow key={r.id} read={r} />
                ))}
              </div>
            )}
            {leads ? <PickBook clubId={club.id} /> : null}
          </section>
          <ThreadsSection
            readId={club.id}
            base={`/reads/${slug}`}
            threads={page.threads}
            canWrite={canWrite}
            leads={leads}
          />
          <PollsSection readId={club.id} polls={page.polls} leads={leads} member={viewerId} />
          <ClubWantList clubId={club.id} canWrite={canWrite} />
          {page.readBefore.length > 0 ? (
            <section className="cap-stack" data-gap="4">
              <h2 className="cap-title" data-size="3">
                Read before
              </h2>
              <div className="cap-stack" data-gap="3">
                {page.readBefore.map((r) => (
                  <ReadRow key={r.id} read={r} />
                ))}
              </div>
            </section>
          ) : null}
        </div>
        <aside className="cap-stack" data-gap="7">
          <MeetingsSection readId={club.id} meetings={page.meetings} leads />
          <ClubRecord clubId={club.id} />
          {leads ? null : <Members readId={club.id} title="Members" first={page.people} />}
          {seat.role === "owner" ? null : (
            <Leave
              readId={club.id}
              label="Leave this club"
              note="Leaving also gives up your seat in what the club is reading."
              onLeft={() => void navigate("/clubs")}
            />
          )}
        </aside>
      </div>
      {page.leading ? (
        <ClubLead page={{ ...page, leading: page.leading }} viewerId={viewerId} />
      ) : null}
    </>
  );
}

export default function ClubDetail({ loaderData, params }: Route.ComponentProps) {
  const page = useBookClubPage(params.slug, loaderData.page, loaderData.code).data;
  const { club } = page;

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="3">
          <h1 className="cap-title" data-size="1">
            {club.name}
          </h1>
          {club.about ? <p className="fx-club-detail-text">{club.about}</p> : null}
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            A book club run by{" "}
            {club.leader ? (
              <Link to={`/u/${club.leader.username}`}>{personName(club.leader)}</Link>
            ) : (
              personName(null)
            )}{" "}
            · {club.memberCount} {club.memberCount === 1 ? "member" : "members"}
          </p>
        </div>
        {page.view === "member" ? (
          <MemberClub page={page} viewerId={loaderData.viewerId} />
        ) : (
          <PublicClub {...loaderData} page={page} />
        )}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };

export { ErrorBoundary } from "~/components/route-error";
