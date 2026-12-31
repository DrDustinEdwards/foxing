// The one meeting form, for a new meeting and for changing one: when, where, who hosts, how many can come, whether it repeats, and
// the chapters it discusses.
import { useCreateMeeting, useMeetingReads, useReadPeople, useUpdateMeeting } from "@foxing/client";
import { personName } from "@foxing/client/read-words";
import {
  discussedRead,
  HOST_HELP,
  MEETING_KINDS,
  MEETING_REPEATS,
  type MeetingDraft,
  meetingDraft,
  meetingChanges,
  meetingFieldsFrom,
  REPEAT_HELP,
} from "@foxing/client/talk-forms";
import type { MeetingRepeat, MeetingScope, ReadMeeting } from "@foxing/types";
import { useState } from "react";
import { View } from "react-native";
import { Choice, Line, ShowMore, TextField } from "@/components/ui/form-parts";
import { FormSheet } from "@/components/ui/form-sheet";
import { MomentField } from "@/components/ui/moment-field";
import { webUrlOrNull } from "@/lib/web-url";

const NOBODY = { value: "", label: "Nobody in particular" };

export function MeetingForm({
  readId,
  meeting,
  startsAt,
  onDone,
}: {
  readId: string;
  /** The meeting being changed; none for a new one. */
  meeting?: ReadMeeting;
  /** A new meeting's date, when a date poll chose it. */
  startsAt?: number | null;
  onDone: () => void;
}) {
  const create = useCreateMeeting();
  const update = useUpdateMeeting();
  const { error, pending } = meeting ? update : create;
  const [draft, setDraft] = useState(() => meetingDraft(meeting, startsAt));
  const [repeat, setRepeat] = useState<MeetingRepeat | "">("");
  const [scope, setScope] = useState<MeetingScope>("one");
  const [problem, setProblem] = useState<string | null>(null);
  const edit = (change: Partial<MeetingDraft>) => setDraft((d) => ({ ...d, ...change }));
  const meetingReads = useMeetingReads(readId, true).data;
  const reads = meetingReads?.reads ?? [];
  const read = discussedRead(reads, draft.readId);
  const list = useReadPeople(readId);
  const people = (list.data?.pages.flatMap((page) => page.people) ?? []).map((p) => ({
    value: p.userId,
    label: personName(p.profile),
  }));
  // The saved host may be on a page of members not loaded yet.
  const host = meeting?.host;
  const hosts =
    host && !people.some((p) => p.value === host.id)
      ? [{ value: host.id, label: host.name }, ...people]
      : people;
  const chapters = (read?.chapters ?? []).map((c) => ({ value: c.id, label: c.title }));

  async function save() {
    const fields = meetingFieldsFrom(draft, read);
    if (typeof fields === "string") return setProblem(fields);
    if (fields.locationUrl && !webUrlOrNull(fields.locationUrl))
      return setProblem("The video link must start with https:// or http://");
    setProblem(null);
    const done = meeting
      ? await update.run({
          meetingId: meeting.id,
          ...meetingChanges(fields, !!meetingReads),
          scope,
        })
      : await create.run({ readId, ...fields, ...(repeat && { repeat }) });
    if (done) onDone();
  }

  return (
    <FormSheet
      title={meeting ? "Change the meeting" : "New meeting"}
      action={meeting ? "Save" : "Schedule"}
      busy={pending}
      error={problem ?? error}
      onClose={onDone}
      onSave={() => void save()}
    >
      <TextField
        label="What is the meeting?"
        maxLength={240}
        value={draft.title}
        onChangeText={(title) => edit({ title })}
      />
      <MomentField
        label="Starts"
        value={draft.startsAt}
        onChange={(at) => edit({ startsAt: at })}
      />
      <MomentField
        label="Ends (optional)"
        optional
        value={draft.endsAt}
        onChange={(at) => edit({ endsAt: at })}
      />
      {meeting ? null : (
        <View>
          <Choice label="Repeats" options={MEETING_REPEATS} value={repeat} onChange={setRepeat} />
          <Line tone="dim" size={12}>
            {REPEAT_HELP}
          </Line>
        </View>
      )}
      <Choice
        label="Where"
        options={MEETING_KINDS}
        value={draft.kind}
        onChange={(kind) => edit({ kind })}
      />
      {draft.kind === "virtual" ? null : (
        <>
          <TextField
            label="Place"
            maxLength={240}
            value={draft.place}
            onChangeText={(place) => edit({ place })}
          />
          <TextField
            label="Address (optional)"
            maxLength={500}
            value={draft.address}
            onChangeText={(address) => edit({ address })}
          />
        </>
      )}
      {draft.kind === "in_person" ? null : (
        <TextField
          label="Video link"
          placeholder="https://"
          keyboardType="url"
          autoCapitalize="none"
          value={draft.link}
          onChangeText={(link) => edit({ link })}
        />
      )}
      <View style={{ gap: 6 }}>
        <Choice
          label="Host (optional)"
          options={[NOBODY, ...hosts]}
          value={draft.hostId}
          onChange={(hostId) => edit({ hostId })}
        />
        <ShowMore list={list} />
        <Line tone="dim" size={12}>
          {HOST_HELP}
        </Line>
      </View>
      <TextField
        label="How many can come (optional)"
        short
        keyboardType="number-pad"
        maxLength={5}
        value={draft.limit}
        onChangeText={(limit) => edit({ limit })}
      />
      {reads.length > 1 ? (
        <Choice
          label="Which read does it discuss? (optional)"
          options={[
            { value: "", label: "None" },
            ...reads.map((r) => ({ value: r.id, label: r.title })),
          ]}
          value={draft.readId}
          onChange={(id) => edit({ readId: id, from: "", to: "" })}
        />
      ) : null}
      {chapters.length > 0 ? (
        <Choice
          label="Chapters it discusses, from (optional)"
          options={[{ value: "", label: "No chapters" }, ...chapters]}
          value={draft.from}
          onChange={(from) => edit({ from, to: "" })}
        />
      ) : null}
      {draft.from ? (
        <Choice
          label="Up to"
          options={[
            { value: "", label: "Only that chapter" },
            ...chapters.slice(chapters.findIndex((c) => c.value === draft.from) + 1),
          ]}
          value={draft.to === draft.from ? "" : draft.to}
          onChange={(to) => edit({ to })}
        />
      ) : null}
      <TextField
        label="Notes (optional)"
        tall={90}
        maxLength={4000}
        value={draft.about}
        onChangeText={(about) => edit({ about })}
      />
      {meeting?.repeat && meeting.canCallOff ? (
        <Choice
          label="This meeting repeats. Change"
          options={[
            { value: "one", label: "Only this meeting" },
            { value: "following", label: "This and the later ones" },
          ]}
          value={scope}
          onChange={setScope}
        />
      ) : null}
    </FormSheet>
  );
}
