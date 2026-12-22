import { useReadLive } from "@foxing/client";
import { useBookClubPage } from "@foxing/client/book-clubs";
import { personName } from "@foxing/client/read-words";
import { createDb, views } from "@foxing/core";
import type { BookClubMemberPage, BookClubPublicPage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { useState } from "react";
import { redirect, useNavigate } from "react-router";
import { ClubLead, PickBook } from "~/components/clubs/club-lead";
import { GiveSection } from "~/components/clubs/club-money";
import { LeadEarnings } from "~/components/reads/lead-earnings";
import { PaidNote } from "~/components/reads/paid-note";
import { PageShell } from "~/components/page-shell";
import { Join } from "~/components/reads/join";
import { Leave, Members } from "~/components/reads/members";
import { ReadRow } from "~/components/reads/read-row";
import { MeetingsSection, PollsSection, ThreadsSection } from "~/components/reads/read-talk";
import { Container } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/club-detail";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user, profile } = await requireProfile(env, request);
  const url = new URL(request.url);
  // A link-only club opens to a person who is not in it only with its code.
  const code = url.searchParams.get("code") ?? undefined;
  const db = createDb(env.DB);
  const page = await views.bookClubPage(db, params.slug, user.id, code);
  if (!page) {
    // An old club address whose club became a read lands on the read.
    const at = await views.pageKind(db, params.slug, user.id);
    if (at?.kind === "read") throw redirect(`/reads/${at.slug}${url.search}`, 301);
    if (at?.kind === "writer") throw redirect(`/writers/${at.slug}`);
    throw new Response("Not found", { status: 404 });
  }
  return { page, code, viewerId: user.id, adult: !!profile.adultConfirmedAt, origin: url.origin };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(`${loaderData?.page.club.name ?? "Book club"} | Foxing`);
}

function PublicClub({
  page,
  code,
  adult,
}: {
  page: BookClubPublicPage;
  code?: string;
  adult: boolean;
}) {
  const { club, seat } = page;
  const [now] = club.reading;
  return (
    <>
      <p className="cap-text">
        {now?.book ? `Reading ${now.book.title} by ${now.book.author}.` : "Between books."}
      </p>
      <Join
        id={club.id}
        what="club"
        price={club.price}
        canJoin={club.canJoin}
        memberApproval={club.memberApproval}
        seat={seat}
        code={code}
        adult={adult}
      />
    </>
  );
}

type MemberProps = { page: BookClubMemberPage; viewerId: string; origin: string };

function MemberClub({ page, viewerId, origin }: MemberProps) {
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
            slug={slug}
            threads={page.threads}
            canWrite={canWrite}
            search
          />
          <PollsSection readId={club.id} polls={page.polls} leads={leads} member={viewerId} />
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
            readId={club.id}
            meetings={page.meetings}
            leads
            viewerId={viewerId}
            sets={leads}
            owner={seat.role === "owner"}
          />
          {seat.role === "owner" ? null : (
            <GiveSection
              readId={club.id}
              price={club.price}
              origin={origin}
              memberApproval={club.memberApproval}
            />
          )}
          {seat.seesMoney && seat.role !== "owner" ? (
            <section className="cap-stack" data-gap="4">
              <h2 className="cap-title" data-size="4">
                Earnings
              </h2>
              <LeadEarnings readId={club.id} helper />
            </section>
          ) : null}
          {leads ? null : <Members readId={club.id} title="Members" first={page.people} />}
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
            · {club.memberCount} {club.memberCount === 1 ? "member" : "members"}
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

export { ErrorBoundary } from "~/components/route-error";
