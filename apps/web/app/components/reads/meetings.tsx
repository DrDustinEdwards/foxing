// A read's or a book club's meetings: when and where, who hosts, who is coming and what they bring, the waiting list, and each
// meeting's own thread. The people who run a meeting change it, call it off and tick who came. In a read its leaders add one;
// in a book club any member does.
import { useCancelMeeting, useMarkAttended, useMeetingThread, useRsvp } from "@foxing/client";
import { plural } from "@drdustinedwards/site-helpers/text";
import type { MeetingPerson, ReadMeeting } from "@foxing/types";
import { useNow } from "capsomer/react/hooks";
import { Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { lazy, Suspense, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { MeetingMoney } from "~/components/clubs/club-money";
import { RoomCard } from "~/components/video/room-card";
import { FormError } from "~/components/ui";
import { toField } from "~/lib/read-form";

const MeetingForm = lazy(() => import("./meeting-form"));
const LeadQuestions = lazy(() => import("./lead-questions"));

const REPEATS = { weekly: "Every week", biweekly: "Every two weeks", monthly: "Every month" };
const ANSWERS = [
  ["going", "Going"],
  ["maybe", "Maybe"],
  ["not_going", "Can't"],
] as const;

/** Where the page shows a meeting's price or shared cost: who is looking; `sets` when they lead, `owner` when the money is theirs. */
type Money = { viewerId?: string; sets?: boolean; owner?: boolean };

/** "Ann (the wine), Ben": who answered, with what each brings. */
const names = (people: MeetingPerson[]) =>
  people.map((p) => (p.bringing ? `${p.name} (${p.bringing})` : p.name)).join(", ");

function Meeting({
  readId,
  base,
  m,
  past,
  viewerId,
  sets,
  owner,
}: {
  readId: string;
  base: string;
  m: ReadMeeting;
  past: boolean;
} & Money) {
  const now = useNow(60_000);
  const rsvp = useRsvp();
  const cancel = useCancelMeeting();
  const attended = useMarkAttended();
  const thread = useMeetingThread();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const full = m.rsvpLimit !== null && m.rsvps.going >= m.rsvpLimit;
  const mine = m.myRsvp === "waitlisted" ? "going" : m.myRsvp;
  const where = [m.locationName, m.locationAddress].filter(Boolean).join(", ");

  async function talk() {
    const made = m.threadId
      ? { threadId: m.threadId }
      : await thread.run({ readId, meetingId: m.id });
    if (made) void navigate(`${base}/t/${made.threadId}`);
  }

  if (editing)
    return (
      <li>
        <Suspense fallback={null}>
          <MeetingForm readId={readId} meeting={m} onDone={() => setEditing(false)} />
        </Suspense>
      </li>
    );

  return (
    <li className="cap-card cap-stack fx-club-schedule-card-3" data-gap="4">
      <div className="cap-stack" data-gap="2">
        <p className="fx-club-schedule-text-3">{m.title}</p>
        {/* The viewer's zone, named, with UTC beside it, so members in other zones read the same moment. */}
        <p className="cap-text" data-size="tiny" data-tone="dim" data-face="ui">
          <Time at={m.meetingDate} format="exact" />
          {m.endDate ? (
            <>
              {" to "}
              <Time at={m.endDate} format="exact" />
            </>
          ) : null}
        </p>
        <p className="cap-text" data-size="tiny" data-tone="dim" data-face="ui">
          {[
            m.repeat ? REPEATS[m.repeat] : null,
            m.host ? `Hosted by ${m.host.name}` : null,
            m.discusses
              ? m.discusses.from === m.discusses.to
                ? `Discusses ${m.discusses.from}`
                : `Discusses ${m.discusses.from} to ${m.discusses.to}`
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {where ? (
          <p className="cap-text" data-size="small" data-face="ui">
            {where}
          </p>
        ) : null}
        {m.locationUrl && !m.isCancelled ? (
          <p>
            <a
              href={m.locationUrl}
              rel="noreferrer"
              target="_blank"
              className="fx-club-schedule-btn"
            >
              Join the video call
            </a>
          </p>
        ) : null}
        {m.videoRoom && !m.isCancelled && !past ? (
          <RoomCard readSlug={readId} meetingId={m.id} />
        ) : null}
        {m.description ? (
          <p className="cap-text" data-size="small">
            {m.description}
          </p>
        ) : null}
      </div>

      {m.isCancelled ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          Called off
        </p>
      ) : (
        <>
          {past ? null : (
            <div className="cap-stack" data-gap="2">
              <div className="fx-club-schedule-row">
                {ANSWERS.map(([status, label]) => (
                  <button
                    key={status}
                    type="button"
                    disabled={rsvp.pending}
                    onClick={() => void rsvp.run({ readId, meetingId: m.id, status })}
                    aria-pressed={mine === status}
                    className="cap-chip"
                  >
                    {status === "going" && full && m.myRsvp !== "going"
                      ? "Join the waiting list"
                      : label}
                  </button>
                ))}
              </div>
              {m.myRsvp === "waitlisted" ? (
                <p className="cap-text" data-size="small" data-face="ui">
                  You are on the waiting list. If a place opens you get it, and Foxing tells you.
                </p>
              ) : null}
              {m.myRsvp === "going" ? (
                <form
                  className="fx-club-schedule-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const bringing = String(new FormData(e.currentTarget).get("bringing") ?? "");
                    void rsvp.run({ readId, meetingId: m.id, status: "going", bringing });
                  }}
                >
                  <input
                    name="bringing"
                    maxLength={200}
                    defaultValue={m.myBringing ?? ""}
                    aria-label="What are you bringing?"
                    placeholder="Bringing something?"
                    className="cap-input"
                  />
                  <button type="submit" disabled={rsvp.pending} className="fx-club-schedule-btn">
                    Save
                  </button>
                </form>
              ) : null}
            </div>
          )}
          <div className="cap-stack" data-gap="1">
            <p className="cap-text" data-size="tiny" data-tone="dim" data-face="ui">
              {[
                m.rsvpLimit === null
                  ? `${m.rsvps.going} going`
                  : `${m.rsvps.going} of ${m.rsvpLimit} places taken`,
                m.rsvps.maybe ? `${m.rsvps.maybe} maybe` : null,
                m.rsvps.waitlisted ? `${m.rsvps.waitlisted} waiting` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {(
              [
                ["Going", m.going],
                ["Maybe", m.maybe],
                ["Waiting", m.waiting],
              ] as const
            ).map(([label, people]) =>
              people.length ? (
                <p key={label} className="cap-text" data-size="small" data-face="ui">
                  {label}: {names(people)}
                </p>
              ) : null,
            )}
          </div>
          {past && m.canChange && m.going.length + m.maybe.length > 0 ? (
            <fieldset className="cap-stack" data-gap="1">
              <legend className="cap-text" data-size="small" data-face="ui">
                Who came?
              </legend>
              {[...m.going, ...m.maybe].map((p) => (
                <label key={p.id} className="cap-text" data-size="small" data-face="ui">
                  <input
                    type="checkbox"
                    checked={!!p.attended}
                    onChange={(e) =>
                      attended.fire({
                        readId,
                        meetingId: m.id,
                        userId: p.id,
                        attended: e.target.checked,
                      })
                    }
                  />{" "}
                  {p.name}
                </label>
              ))}
            </fieldset>
          ) : null}
          <div className="fx-club-schedule-row">
            {past ? null : (
              <a href={`/api/v1/meetings/${m.id}.ics`} className="fx-club-schedule-btn">
                Add to calendar
              </a>
            )}
            <Link to={`/meetings/${m.id}`} className="fx-club-schedule-btn">
              Get ready for it
            </Link>
            <button type="button" onClick={() => void talk()} className="fx-club-schedule-btn">
              {m.threadId ? "Open its thread" : "Start its thread"}
            </button>
            {m.discusses?.canDraft && m.discusses.bookId ? (
              <button
                type="button"
                onClick={() => setDrafting((v) => !v)}
                className="fx-club-schedule-btn"
              >
                {drafting ? "Close the questions" : "Draft questions"}
              </button>
            ) : null}
            {m.canChange ? (
              <>
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="fx-club-schedule-btn"
                >
                  Change
                </button>
                <button
                  type="button"
                  disabled={cancel.pending}
                  onClick={() => void cancel.run({ readId, meetingId: m.id })}
                  className="fx-club-schedule-btn-2"
                >
                  Call off
                </button>
                {m.repeat && !past ? (
                  <button
                    type="button"
                    disabled={cancel.pending}
                    onClick={() => void cancel.run({ readId, meetingId: m.id, scope: "following" })}
                    className="fx-club-schedule-btn-2"
                  >
                    Call off this and the later ones
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
        </>
      )}
      {viewerId ? (
        <MeetingMoney
          meeting={m}
          leads={!!sets}
          owner={!!owner}
          viewerId={viewerId}
          mayPay={!m.isCancelled && m.meetingDate > now}
        />
      ) : null}
      {drafting && m.discusses?.bookId ? (
        <Suspense fallback={null}>
          <LeadQuestions
            readId={m.discusses.readId}
            bookId={m.discusses.bookId}
            chapterId={m.discusses.toChapterId}
            title={m.title}
            meeting={{ id: m.id, fromChapterId: m.discusses.fromChapterId, ofId: readId, base }}
          />
        </Suspense>
      ) : null}
      <FormError error={rsvp.error ?? cancel.error ?? attended.error ?? thread.error} />
    </li>
  );
}

export function MeetingsSection({
  readId,
  base,
  meetings,
  leads,
  privateRoom = false,
  ...money
}: {
  readId: string;
  /** Where this read's or club's thread pages live. */
  base: string;
  meetings: ReadMeeting[];
  /** May add a meeting: a read's leaders, and in a book club every member. */
  leads: boolean;
  /** The read or club is private, so its leaders may hold a meeting in a video room. */
  privateRoom?: boolean;
} & Money) {
  const video = privateRoom && !!money.sets;
  // "Plan a meeting for" under a closed date poll comes here with the winning date.
  const [params, setParams] = useSearchParams();
  const asked = Number(params.get("meet"));
  const from = leads && Number.isFinite(asked) && asked > 0 ? toField(asked) : undefined;
  const [adding, setAdding] = useState(false);
  const open = adding || !!from;
  const close = () => {
    setAdding(false);
    if (from)
      setParams(
        (now) => {
          now.delete("meet");
          return now;
        },
        { replace: true, preventScrollReset: true },
      );
  };
  // The server's clock decided what is sent; the page sorts by the meeting's end, or two hours in when it has none.
  const [now] = useState(() => Date.now());
  const over = (m: ReadMeeting) => (m.endDate ?? m.meetingDate + 7_200_000) < now;
  // A meeting called off stays in view until its time has passed, so nobody turns up.
  const upcoming = meetings.filter((m) => !over(m));
  const before = meetings.filter((m) => over(m) && !m.isCancelled).reverse();

  return (
    <section className="cap-stack" data-gap="4" id="meetings">
      <div className="cap-spread" data-gap="4" data-align="center">
        <h2 className="cap-title" data-size="4">
          Meetings
        </h2>
        {leads ? (
          <button
            type="button"
            onClick={open ? close : () => setAdding(true)}
            className="fx-club-schedule-btn"
          >
            {open ? "Cancel" : "Add"}
          </button>
        ) : null}
      </div>
      {open ? (
        <Suspense fallback={null}>
          <MeetingForm key={from} video={video} readId={readId} startsAt={from} onDone={close} />
        </Suspense>
      ) : null}
      {upcoming.length === 0 ? (
        <p className="fx-club-schedule-text-2">No meetings scheduled.</p>
      ) : (
        <ul className="cap-stack" data-gap="3">
          {upcoming.map((m) => (
            <Meeting key={m.id} readId={readId} base={base} m={m} past={false} {...money} />
          ))}
        </ul>
      )}
      {before.length > 0 ? (
        <details>
          <summary className="fx-club-schedule-btn">
            {plural(before.length, "past meeting")}
          </summary>
          <ul className="cap-stack" data-gap="3">
            {before.map((m) => (
              <Meeting key={m.id} readId={readId} base={base} m={m} past {...money} />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
