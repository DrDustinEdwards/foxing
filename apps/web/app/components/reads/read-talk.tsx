// What a read's page shows beside its threads (threads.tsx) and polls (polls.tsx): the meetings its leaders set up. A book club's
// page shows the same; there any member starts a meeting.
import { useCreateMeeting, useRsvp } from "@foxing/client";
import type { ReadMeeting } from "@foxing/types";
import { Time } from "capsomer/react/time";
import { useNow } from "capsomer/react/hooks";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { MeetingMoney } from "~/components/clubs/club-money";
import { FormError } from "~/components/ui";
import { toField } from "~/lib/read-form";

export function MeetingsSection({
  readId,
  meetings,
  leads,
  viewerId,
  sets,
  owner,
}: {
  readId: string;
  meetings: ReadMeeting[];
  /** May add a meeting: a read's leaders, and in a book club every member. */
  leads: boolean;
  /** The viewer, where the page shows a meeting's price or shared cost; `sets` when they lead and may set it, `owner` when the money is theirs. */
  viewerId?: string;
  sets?: boolean;
  owner?: boolean;
}) {
  const now = useNow(60_000);
  const createMeeting = useCreateMeeting();
  const rsvp = useRsvp();
  // "Plan a meeting for" under a closed date poll comes here with the winning date.
  const [params] = useSearchParams();
  const asked = Number(params.get("meet"));
  const from = leads && Number.isFinite(asked) && asked > 0 ? toField(asked) : undefined;
  const [open, setOpen] = useState(!!from);

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const meetingDate = new Date(String(form.get("date") ?? "")).getTime();
    // A blank or unreadable date is refused, not turned into "now".
    if (!Number.isFinite(meetingDate)) return;
    const r = await createMeeting.run({
      readId,
      title: String(form.get("title") ?? "").trim(),
      meetingDate,
    });
    if (r) setOpen(false);
  }

  return (
    <section className="cap-stack" data-gap="4" id="meetings">
      <div className="cap-spread" data-gap="4" data-align="center">
        <h2 className="cap-title" data-size="4">
          Meetings
        </h2>
        {leads ? (
          <button type="button" onClick={() => setOpen((v) => !v)} className="fx-club-schedule-btn">
            {open ? "Cancel" : "Add"}
          </button>
        ) : null}
      </div>
      {open ? (
        <form onSubmit={(e) => void create(e)} className="cap-card fx-club-schedule-card-2">
          <input
            name="title"
            required
            placeholder="Meeting title"
            aria-label="Meeting title"
            className="cap-input"
          />
          <input
            name="date"
            type="datetime-local"
            defaultValue={from}
            required
            aria-label="Meeting date and time"
            className="cap-input"
          />
          <button
            type="submit"
            disabled={createMeeting.pending}
            className="cap-btn"
            data-variant="primary"
            data-size="sm"
          >
            Schedule
          </button>
          <FormError error={createMeeting.error} />
        </form>
      ) : null}
      {meetings.length === 0 ? (
        <p className="fx-club-schedule-text-2">No meetings scheduled.</p>
      ) : (
        <ul className="cap-stack" data-gap="3">
          {meetings.map((m) => (
            <li key={m.id} className="cap-card cap-stack fx-club-schedule-card-3" data-gap="5">
              <div className="cap-stack" data-gap="3">
                <p className="fx-club-schedule-text-3">{m.title}</p>
                {/* The viewer's zone, named, with UTC beside it, so members in other zones read the same
                  moment; Capsomer's Time hydrates cleanly from the server's UTC. */}
                <p className="cap-text" data-size="tiny" data-tone="dim" data-face="ui">
                  <Time at={m.meetingDate} format="exact" />
                </p>
              </div>
              {!m.isCancelled ? (
                <div className="fx-club-schedule-row">
                  {(["going", "maybe", "not_going"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => rsvp.fire({ readId, meetingId: m.id, status: s })}
                      aria-pressed={m.myRsvp === s}
                      className="cap-chip"
                    >
                      {s === "not_going" ? "Can't" : s}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="cap-text" data-size="tiny" data-tone="dim" data-face="ui">
                  Canceled
                </p>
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
            </li>
          ))}
        </ul>
      )}
      <FormError error={rsvp.error} />
    </section>
  );
}
