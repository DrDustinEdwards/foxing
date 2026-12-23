// The one meeting form, for a new meeting and for changing one: when, where (a place, a link, or both), who hosts, how many
// can come, whether it repeats, and the chapters it discusses. Loaded when "Add" or "Change" is pressed.
import { useCreateMeeting, useMeetingReads, useReadPeople, useUpdateMeeting } from "@foxing/client";
import { personName } from "@foxing/client/read-words";
import type { MeetingFields, MeetingRepeat, ReadMeeting } from "@foxing/types";
import { useId, useState } from "react";
import { FormError } from "~/components/ui";
import { toField } from "~/lib/read-form";

const PLACES = [
  ["virtual", "Online"],
  ["in_person", "In person"],
  ["hybrid", "In person and online"],
] as const;

export default function MeetingForm({
  readId,
  meeting,
  startsAt,
  video = false,
  onDone,
}: {
  readId: string;
  /** The meeting being changed; none for a new one. */
  meeting?: ReadMeeting;
  /** A new meeting's date, when the page came with one (a date poll's winner). */
  startsAt?: string;
  /** May ask for a Foxing video room. */
  video?: boolean;
  onDone: () => void;
}) {
  const create = useCreateMeeting();
  const update = useUpdateMeeting();
  const { error, pending } = meeting ? update : create;
  const id = useId();
  const [kind, setKind] = useState<MeetingFields["meetingType"]>(
    (meeting?.meetingType as MeetingFields["meetingType"] | undefined) ?? "virtual",
  );
  const [readOf, setReadOf] = useState(meeting?.discusses?.readId ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const reads = useMeetingReads(readId, true).data?.reads ?? [];
  const people = useReadPeople(readId).data?.pages.flatMap((page) => page.people) ?? [];
  // A read discusses its own chapters; a club with one read has nothing to choose either.
  const read = reads.find((r) => r.id === readOf) ?? (reads.length === 1 ? reads[0] : undefined);
  const field = (name: string, label: string, props: React.ComponentProps<"input">) => (
    <div className="cap-field">
      <label htmlFor={`${id}-${name}`}>{label}</label>
      <input id={`${id}-${name}`} name={name} className="cap-input" {...props} />
    </div>
  );

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim() || null;
    const at = (name: string) => {
      const ms = new Date(String(form.get(name) ?? "")).getTime();
      return Number.isFinite(ms) ? ms : null;
    };
    const meetingDate = at("date");
    // A blank or unreadable date is refused, not turned into "now".
    if (meetingDate === null) return setProblem("Give the date and time.");
    const fromChapterId = read ? text("from") : null;
    const fields: MeetingFields = {
      title: text("title") ?? "",
      description: text("description"),
      meetingDate,
      endDate: at("end"),
      meetingType: kind,
      locationName: kind === "virtual" ? null : text("place"),
      locationAddress: kind === "virtual" ? null : text("address"),
      locationUrl: kind === "in_person" ? null : text("link"),
      rsvpLimit: Number(form.get("limit")) || null,
      hostId: text("host"),
      discussesReadId: fromChapterId && read ? read.id : null,
      fromChapterId,
      toChapterId: fromChapterId ? (text("to") ?? fromChapterId) : null,
    };
    setProblem(null);
    const repeat = text("repeat") as MeetingRepeat | null;
    const done = meeting
      ? await update.run({
          readId,
          meetingId: meeting.id,
          ...fields,
          scope: form.get("scope") === "following" ? "following" : "one",
        })
      : await create.run({
          readId,
          ...fields,
          ...(repeat && { repeat }),
          ...(form.get("videoRoom") === "on" && { videoRoom: true }),
        });
    if (done) onDone();
  }

  return (
    <form
      onSubmit={(e) => void save(e)}
      className="cap-card cap-stack fx-club-schedule-card-2"
      data-gap="4"
    >
      {field("title", "What is the meeting?", {
        required: true,
        maxLength: 240,
        defaultValue: meeting?.title,
      })}
      {field("date", "Starts", {
        type: "datetime-local",
        required: true,
        defaultValue: meeting ? toField(meeting.meetingDate) : startsAt,
      })}
      {field("end", "Ends (optional)", {
        type: "datetime-local",
        defaultValue: toField(meeting?.endDate ?? null),
      })}
      {meeting ? null : (
        <div className="cap-field">
          <label htmlFor={`${id}-repeat`}>Repeats</label>
          <select id={`${id}-repeat`} name="repeat" className="cap-input" defaultValue="">
            <option value="">Does not repeat</option>
            <option value="weekly">Every week</option>
            <option value="biweekly">Every two weeks</option>
            <option value="monthly">Every month</option>
          </select>
          <p className="cap-text" data-size="small" data-tone="muted">
            A repeat sets this meeting and the next three.
          </p>
        </div>
      )}
      <div className="cap-field">
        <label htmlFor={`${id}-kind`}>Where</label>
        <select
          id={`${id}-kind`}
          className="cap-input"
          value={kind}
          onChange={(e) => setKind(e.target.value as MeetingFields["meetingType"])}
        >
          {PLACES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {kind === "virtual" ? null : (
        <>
          {field("place", "Place", { maxLength: 240, defaultValue: meeting?.locationName ?? "" })}
          {field("address", "Address (optional)", {
            maxLength: 500,
            defaultValue: meeting?.locationAddress ?? "",
          })}
        </>
      )}
      {kind === "in_person"
        ? null
        : field("link", "Video link", {
            type: "url",
            placeholder: "https://",
            defaultValue: meeting?.locationUrl ?? "",
          })}
      {video && !meeting && kind !== "in_person" ? (
        <div className="cap-field">
          <label className="cap-text" data-size="small" data-face="ui">
            <input type="checkbox" name="videoRoom" /> Hold it in a Foxing video room
          </label>
          <p className="cap-text" data-size="small" data-tone="muted">
            Camera and microphone start off, nothing is recorded, and you let people in. Needs
            Foxing Plus.
          </p>
        </div>
      ) : null}
      <div className="cap-field">
        <label htmlFor={`${id}-host`}>Host (optional)</label>
        <select
          id={`${id}-host`}
          name="host"
          className="cap-input"
          // Keyed by the list, so the saved host is chosen once the members arrive.
          key={people.length}
          defaultValue={meeting?.host?.id ?? ""}
        >
          <option value="">Nobody in particular</option>
          {meeting?.host && !people.some((p) => p.userId === meeting.host?.id) ? (
            <option value={meeting.host.id}>{meeting.host.name}</option>
          ) : null}
          {people.map((p) => (
            <option key={p.userId} value={p.userId}>
              {personName(p.profile)}
            </option>
          ))}
        </select>
        <p className="cap-text" data-size="small" data-tone="muted">
          The host can change the meeting and call it off.
        </p>
      </div>
      {field("limit", "How many can come (optional)", {
        type: "number",
        min: 1,
        defaultValue: meeting?.rsvpLimit ?? "",
      })}
      {reads.length > 1 ? (
        <div className="cap-field">
          <label htmlFor={`${id}-read`}>Which read does it discuss? (optional)</label>
          <select
            id={`${id}-read`}
            className="cap-input"
            value={readOf}
            onChange={(e) => setReadOf(e.target.value)}
          >
            <option value="">None</option>
            {reads.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {read && read.chapters.length > 0 ? (
        <div className="cap-field">
          <label htmlFor={`${id}-from`}>Chapters it discusses (optional)</label>
          {(["from", "to"] as const).map((end) => (
            <select
              key={`${end}-${read.id}`}
              id={end === "from" ? `${id}-from` : undefined}
              name={end}
              aria-label={end === "to" ? "Up to chapter" : undefined}
              className="cap-input"
              defaultValue={
                (end === "from"
                  ? meeting?.discusses?.fromChapterId
                  : meeting?.discusses?.toChapterId) ?? ""
              }
            >
              <option value="">{end === "from" ? "No chapters" : "Only that chapter"}</option>
              {read.chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {end === "from" ? c.title : `to ${c.title}`}
                </option>
              ))}
            </select>
          ))}
        </div>
      ) : null}
      <div className="cap-field">
        <label htmlFor={`${id}-description`}>Notes (optional)</label>
        <textarea
          id={`${id}-description`}
          name="description"
          maxLength={4000}
          rows={3}
          defaultValue={meeting?.description ?? ""}
          className="cap-input"
        />
      </div>
      {meeting?.repeat ? (
        <fieldset className="cap-stack" data-gap="2">
          <legend className="cap-text" data-face="ui">
            This meeting repeats. Change:
          </legend>
          <label>
            <input type="radio" name="scope" value="one" defaultChecked /> Only this meeting
          </label>
          <label>
            <input type="radio" name="scope" value="following" /> This and the later ones
          </label>
        </fieldset>
      ) : null}
      <div className="fx-club-schedule-row">
        <button
          type="submit"
          disabled={pending}
          className="cap-btn"
          data-variant="primary"
          data-size="sm"
        >
          {meeting ? "Save" : "Schedule"}
        </button>
        <button type="button" onClick={onDone} className="fx-club-schedule-btn-2">
          Cancel
        </button>
      </div>
      <FormError error={problem ?? error} />
    </form>
  );
}
