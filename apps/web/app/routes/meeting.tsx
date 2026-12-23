import { useReadLive, useRsvp, useUpdateMeeting } from "@foxing/client";
import { useMeetingPrep, useSetHost } from "@foxing/client/book-clubs";
import { views } from "@foxing/core";
import type { MeetingPrep, MeetingPrepChapter } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { useState } from "react";
import { PageShell } from "~/components/page-shell";
import { NoteList, type NotePlace } from "~/components/reads/chapter-notes";
import { HeldBack } from "~/components/reads/held-back";
import { BackHead } from "~/components/reads/back-head";
import { Container, FormError } from "~/components/ui";
import { gated, seatViewer } from "~/lib/read-talk.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/meeting";

const WEEK = 7 * 86_400_000;

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, viewerId, leads } = await seatViewer(context, request);
  const page = await gated(() => views.meetingPrep(db, viewerId, params.id));
  return { page, viewerId, leads: page.read ? await leads(page.read.id) : false };
}

export function meta({ loaderData }: Route.MetaArgs) {
  const page = loaderData?.page;
  return noindexPageMeta(page ? `${page.meeting.title} · ${page.place.name} | Foxing` : "Foxing");
}

/** "7 of 10 have finished Chapter 12", and for whoever may change the meeting one press to give everyone another week. */
function Ready({ page }: { page: MeetingPrep & { ready: NonNullable<MeetingPrep["ready"]> } }) {
  const { meeting, ready } = page;
  const move = useUpdateMeeting();
  const [now] = useState(() => Date.now());
  const ahead = !meeting.isCancelled && meeting.meetingDate > now;
  return (
    <section className="cap-stack" data-gap="3" aria-label="Are we ready">
      <p className="cap-text">
        {ready.finished} of {ready.of} have finished {ready.chapterTitle}.
      </p>
      {ahead && meeting.canChange && ready.finished < ready.of ? (
        <div className="cap-cluster" data-gap="4" data-align="center">
          <button
            type="button"
            className="cap-btn"
            data-size="sm"
            disabled={move.pending}
            onClick={() =>
              move.fire({
                readId: page.read?.id ?? "",
                meetingId: meeting.id,
                meetingDate: meeting.meetingDate + WEEK,
              })
            }
          >
            Move it a week later
          </button>
          <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            Everyone who has not said no is told the new date.
          </span>
        </div>
      ) : null}
      <FormError error={move.error} />
    </section>
  );
}

/** Whose turn it is to host a meeting that has no host yet: anyone may take it, and whoever may change the meeting gives it on. */
function HostTurn({ page, viewerId }: { page: MeetingPrep; viewerId: string }) {
  const { meeting, nextHost } = page;
  const host = useSetHost();
  if (!nextHost) return null;
  const mine = nextHost.id === viewerId;
  return (
    <section className="cap-stack" data-gap="3" aria-label="Host">
      <p className="cap-text">
        {mine ? "It is your turn to host" : `${nextHost.name} is next to host`}
        {nextHost.hosted === 0
          ? ": no meeting hosted yet."
          : `: ${nextHost.hosted} hosted, and the longest since a turn.`}
      </p>
      <div className="cap-cluster" data-gap="4">
        {meeting.canChange && !mine ? (
          <button
            type="button"
            className="cap-btn"
            data-size="sm"
            disabled={host.pending}
            onClick={() => host.fire({ meetingId: meeting.id, userId: nextHost.id })}
          >
            Give {nextHost.name} the turn
          </button>
        ) : null}
        <button
          type="button"
          className="cap-btn"
          data-size="sm"
          disabled={host.pending}
          onClick={() => host.fire({ meetingId: meeting.id })}
        >
          I'll host
        </button>
      </div>
      <FormError error={host.error} />
    </section>
  );
}

function Chapter({
  item,
  read,
  viewerId,
  leads,
}: {
  item: MeetingPrepChapter;
  read: NonNullable<MeetingPrep["read"]>;
  viewerId: string;
  leads: boolean;
}) {
  const { chapter } = item;
  const to = `/reads/${read.slug}/chapters/${chapter.chapterId}`;
  const place: NotePlace = {
    readId: read.id,
    bookId: read.bookId,
    chapterId: chapter.chapterId,
    viewerId,
    leads,
    canReply: chapter.gate.group && chapter.gate.write,
  };
  const talk = item.talk ?? [];
  return (
    <section className="cap-stack" data-gap="4">
      <div className="cap-stack" data-gap="2">
        <h2 className="cap-title" data-size="3">
          <Link to={to}>{chapter.title}</Link>
        </h2>
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {chapter.finishedAt ? "You have finished it · " : ""}
          {chapter.finishedCount} finished
        </p>
      </div>
      {!chapter.gate.guidance ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          This chapter has not opened yet.
        </p>
      ) : (
        <>
          {item.leaderNotes && item.leaderNotes.length > 0 ? (
            <NoteList notes={item.leaderNotes} place={place} empty="" />
          ) : null}
          {item.groupNotes ? (
            <>
              <NoteList
                notes={item.groupNotes}
                place={place}
                empty={
                  item.leaderNotes?.length ? "" : "Nobody has shared a note on this chapter yet."
                }
              />
              {talk.length > 0 ? (
                <ul className="cap-stack" data-gap="2" aria-label="Asked and said">
                  {talk.map((p) => (
                    <li key={p.id} className="cap-text" data-size="small">
                      {p.hasSpoiler ? "A post that gives something away" : p.content}
                      <span className="cap-text" data-tone="dim" data-face="ui">
                        {" "}
                        · {p.author?.displayName ?? p.author?.username ?? "A reader"}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="cap-text" data-size="small" data-face="ui">
                <Link to={to}>
                  {item.moreNotes ? "More notes and the talk" : "Answer on the chapter's page"}
                </Link>
              </p>
            </>
          ) : (
            <HeldBack readId={read.id} bookId={read.bookId} chapterId={chapter.chapterId} />
          )}
        </>
      )}
    </section>
  );
}

export default function Meeting({ loaderData, params }: Route.ComponentProps) {
  const { viewerId, leads } = loaderData;
  const page = useMeetingPrep(params.id, loaderData.page).data;
  const { meeting, place, read } = page;
  const rsvp = useRsvp();
  const home = `/${place.kind === "club" ? "clubs" : "reads"}/${place.slug}`;
  const where = [meeting.locationName, meeting.locationAddress].filter(Boolean).join(", ");
  const answer = meeting.myRsvp === "waitlisted" ? "going" : meeting.myRsvp;
  useReadLive(read?.id ?? "");

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <BackHead to={home} back={place.name} title={meeting.title}>
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            {meeting.isCancelled ? "Called off · " : ""}
            <Time at={meeting.meetingDate} format="exact" />
            {where ? ` · ${where}` : ""}
            {meeting.host ? ` · Hosted by ${meeting.host.name}` : ""}
          </p>
          {meeting.description ? (
            <p className="fx-club-detail-text">{meeting.description}</p>
          ) : null}
          {meeting.locationUrl && !meeting.isCancelled ? (
            <p>
              <a href={meeting.locationUrl} rel="noreferrer" target="_blank">
                Join the video call
              </a>
            </p>
          ) : null}
          {meeting.isCancelled ? null : (
            <div className="cap-cluster" data-gap="3" role="group" aria-label="Are you coming">
              {(["going", "maybe", "not_going"] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  className="cap-chip"
                  aria-pressed={answer === status}
                  disabled={rsvp.pending}
                  onClick={() =>
                    rsvp.fire({ readId: read?.id ?? "", meetingId: meeting.id, status })
                  }
                >
                  {status === "going" ? "Going" : status === "maybe" ? "Maybe" : "Can't go"}
                </button>
              ))}
              <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                {meeting.rsvps.going} going
                {meeting.myRsvp === "waitlisted" ? " · you are on the waiting list" : ""}
              </span>
            </div>
          )}
          <FormError error={rsvp.error} />
        </BackHead>

        {page.ready ? <Ready page={{ ...page, ready: page.ready }} /> : null}
        <HostTurn page={page} viewerId={viewerId} />

        {read ? (
          <>
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              What the group shared on the chapters this meeting discusses, in the book's order. A
              chapter opens here when you finish it, or when you ask.
            </p>
            {page.chapters.map((item) => (
              <Chapter
                key={item.chapter.chapterId}
                item={item}
                read={read}
                viewerId={viewerId}
                leads={leads}
              />
            ))}
          </>
        ) : (
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            This meeting names no chapters. Whoever set it can choose the chapters it discusses, and
            the notes on them gather here.
          </p>
        )}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };

export { ErrorBoundary } from "~/components/route-error";
