import { isAdminEmail } from "@dustinedwards/site-runtime/access";
import { useReadLive } from "@foxing/client";
import { useBookClubPage, useMutedUntil } from "@foxing/client/book-clubs";
import { count, personName, priceWords } from "@foxing/client/read-words";
import { views } from "@foxing/core";
import { GENRES } from "@foxing/types";
import type { BookClubMemberPage, BookClubPublicPage, ClubMemberCan } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { data, redirect, useNavigate } from "react-router";
import { ClubLead, PickBook } from "~/components/clubs/club-lead";
import { ClubMark, GetTheBook } from "~/components/clubs/club-links";
import { MONEY_OPEN } from "@foxing/client/not-open";
import { GiveSection } from "~/components/clubs/club-money";
import { ClubRecord, ClubWantList } from "~/components/clubs/club-shelf";
import { LeadEarnings } from "~/components/reads/lead-earnings";
import { PaidNote } from "~/components/reads/paid-note";
import { PageShell } from "~/components/page-shell";
import { Join } from "~/components/reads/join";
import { SignInToJoin, Welcome } from "~/components/reads/join-asks";
import { Bell, Leave, Members } from "~/components/reads/members";
import { ReadRow } from "~/components/reads/read-row";
import { PollsSection } from "~/components/reads/polls";
import { MeetingsSection } from "~/components/reads/meetings";
import { Muted } from "~/components/reads/posts";
import { ThreadsSection } from "~/components/reads/threads";
import { Container } from "~/components/ui";
import { UpdateCard } from "~/components/update-card";
import { affiliateConfig, clubPageHeaders } from "~/lib/loader.server";
import { openPage } from "~/lib/profile.server";
import { signInFrom } from "~/lib/sign-in-path";
import { buildMeta, noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/club-detail";
import "~/styles/clubs.css";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  // A link-only club opens to a person who is not in it only with its code.
  const { env, db, reader, userId, url, code } = await openPage(context, request);
  const page = await views.bookClubPage(db, params.slug, userId, {
    code,
    affiliate: affiliateConfig(env),
    isAdmin: (email) => isAdminEmail(env, email),
  });
  // Signed out, only a listed club opens; anything else asks for the sign-in first.
  if (!reader) {
    if (page?.club.visibility !== "public") throw redirect(signInFrom(request));
    return data(
      {
        page,
        code,
        viewerId: "",
        adult: false,
        signIn: signInFrom(request),
        origin: url.origin,
      },
      // An address carrying a code is that visitor's own, so its page is not stored.
      { headers: clubPageHeaders(!!code) },
    );
  }
  if (!page) {
    // An old club address whose club became a read lands on the read.
    const at = await views.pageKind(db, params.slug, reader.user.id);
    if (at?.kind === "read") throw redirect(`/reads/${at.slug}${url.search}`);
    if (at?.kind === "writer") throw redirect(`/writers/${at.slug}`);
    throw new Response("Not found", { status: 404 });
  }
  return data(
    {
      page,
      code,
      viewerId: reader.user.id,
      adult: !!reader.profile.adultConfirmedAt,
      signIn: null,
      origin: url.origin,
    },
    { headers: clubPageHeaders(true) },
  );
}

export const headers: Route.HeadersFunction = ({ loaderHeaders }) => loaderHeaders;

/** Search engines may find a club only when anyone may open it, and never by a link that carries its code. */
export function meta({ loaderData, location }: Route.MetaArgs) {
  const club = loaderData?.page.club;
  const title = club?.name ?? "Book club";
  return club?.visibility === "public" && !location.search
    ? buildMeta({ title, description: club.about ?? undefined, pathname: location.pathname })
    : noindexPageMeta(`${title} | Foxing`);
}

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
      <GetTheBook page={props.page} />
      {club.price ? <p className="cap-text">Dues: {priceWords(club.price)}</p> : null}
      {signIn ? (
        <SignInToJoin href={signIn} />
      ) : (
        <Join
          id={club.id}
          what="club"
          price={club.price}
          adultsOnly={club.adultsOnly}
          canJoin={club.canJoin}
          full={club.full}
          memberApproval={club.memberApproval}
          seat={props.page.seat}
          code={props.code}
          adult={props.adult}
        />
      )}
    </>
  );
}

type MemberProps = { page: BookClubMemberPage; viewerId: string; origin: string };

function MemberClub({ page, viewerId, origin }: MemberProps) {
  const { club, seat } = page;
  const slug = club.slug ?? club.id;
  const leads = page.leading !== null;
  const mutedUntil = useMutedUntil(seat);
  const canWrite = mutedUntil === null;
  // What the leader lets members do, while they are not muted; the leaders do all of it.
  const may = (what: ClubMemberCan) => canWrite && (leads || club.memberCan.includes(what));
  const navigate = useNavigate();
  useReadLive(club.id);

  return (
    <>
      <Welcome id={club.id} joinedAt={seat.joinedAt} />
      <Muted until={mutedUntil} />
      {seat.status === "past_due" ? <UpdateCard what="your dues" /> : null}
      <p className="cap-text" data-size="small" data-face="ui">
        <Link to={`/clubs/${slug}/year`}>Our year</Link>
      </p>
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
            <GetTheBook page={page} />
            {leads ? <PickBook clubId={club.id} slug={slug} /> : null}
          </section>
          <ThreadsSection
            readId={club.id}
            base={`/reads/${slug}`}
            threads={page.threads}
            nextCursor={page.nextCursor}
            canWrite={may("post")}
            leads={leads}
          />
          <PollsSection
            readId={club.id}
            polls={page.polls}
            leads={leads}
            member={may("poll") ? viewerId : undefined}
          />
          <ClubWantList clubId={club.id} canWrite={canWrite} canPoll={may("poll")} />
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
          <MeetingsSection
            base={`/clubs/${slug}`}
            readId={club.id}
            meetings={page.meetings}
            leads={may("schedule")}
            privateRoom={club.visibility === "private"}
            viewerId={viewerId}
            sets={leads}
            owner={seat.role === "owner"}
          />
          <ClubRecord clubId={club.id} />
          {seat.role === "owner" || !MONEY_OPEN ? null : (
            <GiveSection
              takesMoney={page.takesMoney}
              readId={club.id}
              price={club.price}
              origin={origin}
              memberApproval={club.memberApproval}
            />
          )}
          {MONEY_OPEN && seat.seesMoney && seat.role !== "owner" ? (
            <section className="cap-stack" data-gap="4">
              <h2 className="cap-title" data-size="4">
                Earnings
              </h2>
              <LeadEarnings readId={club.id} helper />
            </section>
          ) : null}
          {leads ? null : <Members readId={club.id} title="Members" first={page.people} />}
          <Bell readId={club.id} notify={seat.notify} />
          {seat.role === "owner" ? null : (
            <Leave
              readId={club.id}
              label="Leave this club"
              order={seat.order}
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
        <PaidNote />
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
            · {count(club.memberCount, "member")}
            <ClubMark club={club} />
          </p>
        </div>
        {page.view === "member" ? (
          <MemberClub {...loaderData} page={page} />
        ) : (
          <PublicClub {...loaderData} page={page} />
        )}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
