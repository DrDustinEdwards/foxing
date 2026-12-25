// A read's or a book club's meetings: when and where, who hosts, who is coming and what they bring, the waiting list, and each
// meeting's own thread. Whoever runs a meeting changes it and ticks who came; its host cannot call it off. In a read its leaders
// add one; in a book club any member does.
import { useCancelMeeting, useMarkAttended, useMeetingThread, useRsvp } from "@foxing/client";
import { plural } from "@drdustinedwards/site-helpers/text";
import {
  answeredLines,
  meetingAnswers,
  meetingLine,
  meetingPlace,
  placesLine,
  splitMeetings,
  WAITLISTED_WORDS,
} from "@foxing/client/talk-words";
import type { ReadMeeting } from "@foxing/types";
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { useNow } from "capsomer/react/hooks";
import { Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { lazy, Suspense, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { MONEY_OPEN, VIDEO_OPEN } from "@foxing/client/not-open";
import { MeetingMoney } from "~/components/clubs/club-money";
import { RoomCard } from "~/components/video/room-card";
import { Field, INPUT } from "~/components/form-fields";
import { Swap } from "~/components/swap";
import { FormError, Status } from "~/components/ui";
import { must, toField } from "~/lib/read-form";
import "~/styles/clubs.css";

const MeetingForm = lazy(() => import("./meeting-form"));
const LeadQuestions = lazy(() => import("./lead-questions"));

/** Where the page shows a meeting's price or shared cost: who is looking; `sets` when they lead, `owner` when the money is theirs. */
type Money = { viewerId?: string; sets?: boolean; owner?: boolean };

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
  const calling = useConfirmAction<"one" | "following">();
  const [editing, setEditing] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [saidBringing, setSaidBringing] = useState(false);
  const where = meetingPlace(m);

  async function talk() {
    const made = m.threadId
      ? { threadId: m.threadId }
      : await thread.run({ readId, meetingId: m.id });
    if (made) void navigate(`${base}/t/${made.threadId}`);
  }

  // The form takes the card's place and gives it back: `Swap` moves the focus with them.
  if (editing)
    return (
      <Swap as="li" step={editing}>
        <Suspense fallback={<Status>Loading...</Status>}>
          <MeetingForm readId={readId} meeting={m} onDone={() => setEditing(false)} />
        </Suspense>
      </Swap>
    );

  return (
    <Swap
      as="li"
      step={editing}
      className="cap-card cap-stack fx-club-schedule-card-2"
      data-gap="4"
    >
      <div className="cap-stack" data-gap="2">
        <h3 className="fx-ui-text">{m.title}</h3>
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
          {meetingLine(m)}
        </p>
        {where ? (
          <p className="cap-text" data-size="small" data-face="ui">
            {where}
          </p>
        ) : null}
        {m.locationUrl && !m.isCancelled && !past ? (
          <p>
            <a href={m.locationUrl} rel="noreferrer" target="_blank" className="fx-ui-accent">
              Join the video call<span className="cap-sr-only"> (opens in a new tab)</span>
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
              <div className="cap-cluster" data-gap="3">
                {meetingAnswers(m, owner).map(({ status, label, mine }) => (
                  <button
                    key={status}
                    type="button"
                    disabled={rsvp.pending}
                    onClick={() => void rsvp.run({ meetingId: m.id, status })}
                    aria-pressed={mine}
                    className="cap-chip"
                  >
                    {label}
                  </button>
                ))}
              </div>
              {m.myRsvp === "waitlisted" ? (
                <p className="cap-text" data-size="small" data-face="ui">
                  {WAITLISTED_WORDS}
                </p>
              ) : null}
              {m.myRsvp === "going" ? (
                <form
                  className="cap-cluster"
                  data-gap="3"
                  data-align="end"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const bringing = String(new FormData(e.currentTarget).get("bringing") ?? "");
                    setSaidBringing(false);
                    void rsvp
                      .run({ meetingId: m.id, status: "going", bringing })
                      .then((done) => setSaidBringing(!!done));
                  }}
                >
                  <Field id={`bringing-${m.id}`} label="What are you bringing? (optional)">
                    <input
                      id={`bringing-${m.id}`}
                      name="bringing"
                      maxLength={200}
                      defaultValue={m.myBringing ?? ""}
                      className={INPUT}
                    />
                  </Field>
                  <button type="submit" disabled={rsvp.pending} className="fx-ui-accent">
                    Save
                  </button>
                  <Status>{saidBringing ? "Saved." : null}</Status>
                </form>
              ) : null}
            </div>
          )}
          <div className="cap-stack" data-gap="1">
            <p className="cap-text" data-size="tiny" data-tone="dim" data-face="ui">
              {placesLine(m)}
            </p>
            {answeredLines(m).map((words) => (
              <p key={words} className="cap-text" data-size="small" data-face="ui">
                {words}
              </p>
            ))}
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
          <div className="cap-cluster" data-gap="3">
            {past ? null : (
              <a href={`/api/v1/meetings/${m.id}.ics`} className="fx-ui-accent">
                Add to calendar
              </a>
            )}
            <Link to={`/meetings/${m.id}`} className="fx-ui-accent">
              Get ready for it
            </Link>
            <button type="button" onClick={() => void talk()} className="fx-ui-accent">
              {m.threadId ? "Open its thread" : "Start its thread"}
            </button>
            {m.discusses?.canDraft && m.discusses.bookId ? (
              <button type="button" onClick={() => setDrafting((v) => !v)} className="fx-ui-accent">
                {drafting ? "Close the questions" : "Draft questions"}
              </button>
            ) : null}
            {m.canChange ? (
              <>
                <button type="button" onClick={() => setEditing(true)} className="fx-ui-accent">
                  Change
                </button>
              </>
            ) : null}
            {m.canCallOff ? (
              <>
                {past && !sets ? null : (
                  <button
                    type="button"
                    disabled={cancel.pending}
                    onClick={(e) => calling.ask("one", e.currentTarget)}
                    className="fx-text-btn"
                  >
                    Call off
                  </button>
                )}
                {m.repeat && !past ? (
                  <button
                    type="button"
                    disabled={cancel.pending}
                    onClick={(e) => calling.ask("following", e.currentTarget)}
                    className="fx-text-btn"
                  >
                    Call off this and the later ones
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
        </>
      )}
      {MONEY_OPEN && viewerId ? (
        <MeetingMoney
          meeting={m}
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
      <ConfirmDialog
        open={calling.subject !== null}
        title={
          calling.subject === "following"
            ? `Call off ${m.title} and every later one?`
            : `Call off ${m.title}?`
        }
        body={[
          "Everyone here is told, and it cannot be put back.",
          ...(m.money ? ["Every ticket and share already paid is given back."] : []),
        ]}
        action="Call off"
        cancelLabel="Keep it"
        perform={async () =>
          must(
            await cancel.run({
              readId,
              meetingId: m.id,
              ...(calling.subject === "following" && { scope: "following" }),
            }),
          )
        }
        {...calling.props}
      />
    </Swap>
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
  const video = VIDEO_OPEN && privateRoom && !!money.sets;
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
  const [opened] = useState(() => Date.now());
  const now = useNow(60_000, opened);
  const { upcoming, past } = splitMeetings(meetings, now);

  return (
    <section className="cap-stack" data-gap="4" id="meetings">
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      <div className="cap-spread" data-gap="4" data-align="center">
        <h2 className="cap-title" data-size="4">
          Meetings
        </h2>
        {leads ? (
          <button
            type="button"
            onClick={open ? close : () => setAdding(true)}
            className="fx-ui-accent"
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
        <p className="fx-ui-dim">No meetings scheduled.</p>
      ) : (
        <ul className="cap-stack" data-gap="3">
          {upcoming.map((m) => (
            <Meeting key={m.id} readId={readId} base={base} m={m} past={false} {...money} />
          ))}
        </ul>
      )}
      {past.length > 0 ? (
        <details>
          <summary className="fx-ui-accent">{plural(past.length, "past meeting")}</summary>
          <ul className="cap-stack" data-gap="3">
            {past.map((m) => (
              <Meeting key={m.id} readId={readId} base={base} m={m} past {...money} />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
