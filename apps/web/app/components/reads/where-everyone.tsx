import { useRsvp } from "@foxing/client";
import { useMembers } from "@foxing/client/book-clubs";
import { personName } from "@foxing/client/read-words";
import {
  aheadWords,
  meetingAnswers,
  meetingPlace,
  splitMeetings,
  whereEveryone,
} from "@foxing/client/talk-words";
import type { ReadMeeting, ReadPageChapter } from "@foxing/types";
import { Avatar } from "capsomer/react/avatar";
import { useNow } from "capsomer/react/hooks";
import { Time } from "capsomer/react/time";
import "capsomer/avatar.css";
import { useState } from "react";
import { CoverImage } from "~/components/cover-image";
import { ButtonLink } from "capsomer/react/link";
import { FormError } from "~/components/ui";
import type { Bar } from "~/lib/tonight";

/** The meeting that comes next, over everything else the read's page says: when, where, and one tap to say yes. */
export function NextMeeting({
  meetings,
  coverUrl,
  owner,
}: {
  meetings: ReadMeeting[];
  coverUrl: string | null;
  owner: boolean;
}) {
  const [opened] = useState(() => Date.now());
  const now = useNow(60_000, opened);
  const rsvp = useRsvp();
  const next = splitMeetings(meetings, now).upcoming.find((m) => !m.isCancelled);
  if (!next) return null;
  const answer = meetingAnswers(next, owner).find((a) => a.status === "going");
  return (
    <section className="fx-block fx-ink fx-cover-row" aria-label="Next meeting">
      <CoverImage src={coverUrl} alt="" fallbackLabel={next.title} sizes="120px" />
      <div className="cap-stack" data-gap="3">
        <h2 className="fx-head" data-size="block">
          <Time at={next.meetingDate} format="exact" />
        </h2>
        <p>
          {next.title}
          {meetingPlace(next) ? `. ${meetingPlace(next)}` : ""}
        </p>
        {answer && !answer.mine ? (
          <button
            type="button"
            className="cap-btn"
            data-variant="primary"
            disabled={rsvp.pending}
            onClick={() => void rsvp.run({ meetingId: next.id, status: "going" })}
          >
            {answer.label === "Going" ? "I will be there" : answer.label}
          </button>
        ) : (
          <ButtonLink to="#meetings">{answer ? "You are going" : "See the meeting"}</ButtonLink>
        )}
        <FormError error={rsvp.error} />
      </div>
    </section>
  );
}

/**
 * The book as its chapters with the readers standing on the one each has reached, of those who share their place; and
 * how much of the talk is still shut to the viewer.
 */
export function WhereEveryoneIs({
  readId,
  slug,
  chapters,
  minutes,
}: {
  readId: string;
  slug: string;
  chapters: ReadPageChapter[];
  /** A chapter's reading time by its id, where Foxing has the text. */
  minutes: Readonly<Record<string, number>>;
}) {
  const { people } = useMembers(readId);
  const bars: Bar[] = chapters.map((c) => ({
    id: c.chapterId,
    minutes: minutes[c.chapterId] ?? null,
  }));
  if (bars.length < 2) return null;
  const open = chapters.find((c) => c.isOpen && !c.finishedAt);
  const ahead = aheadWords(chapters);
  const { at, own, said } = whereEveryone(people, chapters);
  const longest = Math.max(1, ...bars.map((b) => b.minutes ?? 1));
  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="fx-head" data-size="block">
        Where everyone is
      </h2>
      <div className="cap-stack fx-block" data-gap="4">
        <div className="fx-bars" data-people role="img" aria-label={said}>
          {bars.map((b, i) => (
            <span key={b.id}>
              {at
                .get(i)
                ?.slice(0, 3)
                .map((p) => (
                  <Avatar key={p.userId} name={personName(p.profile)} size="sm" />
                ))}
              <i
                data-state={chapters[i].finishedAt ? "read" : undefined}
                data-h={Math.round(3 + 7 * ((b.minutes ?? longest / 2) / longest))}
              />
            </span>
          ))}
        </div>
        <p>
          <strong>{own}</strong>
        </p>
        {ahead ? (
          <p className="fx-block" data-tone="quiet">
            {ahead}
          </p>
        ) : null}
        {open ? (
          <ButtonLink to={`/reads/${slug}/chapters/${open.chapterId}`}>
            Say something about {open.title}
          </ButtonLink>
        ) : null}
      </div>
    </section>
  );
}
