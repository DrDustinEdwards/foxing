import { useJoinByCode, useJoinRead, useLeaveRead, useReadLive } from "@foxing/client";
import { useBookClubPage } from "@foxing/client/book-clubs";
import { personName } from "@foxing/client/read-words";
import { createDb, views } from "@foxing/core";
import type { BookClubMemberPage, BookClubPublicPage } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { useState } from "react";
import { redirect, useNavigate } from "react-router";
import { ClubLead, PickBook } from "~/components/clubs/club-lead";
import { PageShell } from "~/components/page-shell";
import { Members } from "~/components/reads/members";
import { ReadRow } from "~/components/reads/read-row";
import { MeetingsSection, PollsSection, ThreadsSection } from "~/components/reads/read-talk";
import { Container, FormError } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/club-detail";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user } = await requireProfile(env, request);
  const url = new URL(request.url);
  // A link-only club opens to a person who is not in it only with its code.
  const code = url.searchParams.get("code") ?? undefined;
  const db = createDb(env.DB);
  const page = await views.bookClubPage(db, params.slug, user.id, code);
  if (!page) {
    // An old club address whose club became a read lands on the read.
    const at = await views.pageKind(db, params.slug);
    if (at?.kind === "read") throw redirect(`/reads/${at.slug}${url.search}`, 301);
    throw new Response("Not found", { status: 404 });
  }
  return { page, code, viewerId: user.id };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(`${loaderData?.page.club.name ?? "Book club"} | Foxing`);
}

const WAITING: Partial<Record<NonNullable<BookClubPublicPage["seat"]>["status"], string>> = {
  requested: "You asked to join. The club's leader has not answered yet.",
  waitlisted: "You asked to join. The club's leader has not answered yet.",
  banned: "You cannot join this club.",
};

function PublicClub({ page, code }: { page: BookClubPublicPage; code?: string }) {
  const { club, seat } = page;
  const join = useJoinRead();
  const byCode = useJoinByCode();
  const [now] = club.reading;
  const waiting = seat ? WAITING[seat.status] : undefined;

  return (
    <>
      <p className="cap-text">
        {now?.book ? `Reading ${now.book.title} by ${now.book.author}.` : "Between books."}
      </p>
      {waiting ? (
        <p className="cap-text" role="status">
          {waiting}
        </p>
      ) : club.canJoin || seat?.status === "invited" ? (
        <div className="cap-stack" data-gap="3" data-align="start">
          <button
            type="button"
            className="cap-btn"
            data-variant="primary"
            disabled={join.pending || byCode.pending}
            onClick={() => void (code ? byCode.run({ code }) : join.run({ readId: club.id }))}
          >
            {seat?.status === "invited"
              ? "Accept the invitation"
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
  const leave = useLeaveRead();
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
          <MeetingsSection readId={club.id} meetings={page.meetings} leads />
          {leads ? null : <Members readId={club.id} title="Members" first={page.people} />}
          {seat.role === "owner" ? null : (
            <div className="cap-stack" data-gap="3" data-align="start">
              <button
                type="button"
                className="cap-btn"
                disabled={leave.pending}
                onClick={() =>
                  void leave.run({ readId: club.id }).then((left) => left && navigate("/clubs"))
                }
              >
                Leave this club
              </button>
              <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                Leaving also gives up your seat in what the club is reading.
              </p>
              <FormError error={leave.error} />
            </div>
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
          <PublicClub page={page} code={loaderData.code} />
        )}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };

export { ErrorBoundary } from "~/components/route-error";
