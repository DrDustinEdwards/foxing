import { splitMeetings } from "@foxing/client/talk-words";
import type * as W from "@foxing/types";
import { useState } from "react";
import { View } from "react-native";
import { Line, useNow } from "@/components/ui/form-parts";
import { MeetingCard } from "@/components/reads/meeting-card";
import { MeetingForm } from "@/components/reads/meeting-form";
import { PollCard } from "@/components/reads/poll-card";
import { PollForm } from "@/components/reads/poll-form";
import { Button } from "@/components/ui/button";
import { SectionLabel } from "@/components/ui/section-label";

/** How many of a list's settled ones show before "Show all": closed polls and past meetings only grow. */
const FIRST = 3;

function Section<T extends { id: string }>({
  title,
  none,
  add,
  now,
  before,
  beforeLabel,
  row,
}: {
  title: string;
  none: string;
  /** The button that adds one, where the reader may. */
  add?: { label: string; onPress: () => void };
  now: T[];
  before: T[];
  beforeLabel: string;
  row: (item: T, past: boolean) => React.ReactNode;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? before : before.slice(0, FIRST);
  const [open, setOpen] = useState(false);
  return (
    <View style={{ marginTop: 16, gap: 8 }}>
      <SectionLabel>{title}</SectionLabel>
      {now.length === 0 ? <Line tone="dim">{none}</Line> : null}
      {now.map((item) => row(item, false))}
      {add ? <Button quiet label={add.label} onPress={add.onPress} /> : null}
      {before.length > 0 ? (
        <Button
          quiet
          label={open ? `Hide ${beforeLabel.toLowerCase()}` : `${beforeLabel} (${before.length})`}
          onPress={() => setOpen(!open)}
        />
      ) : null}
      {open ? shown.map((item) => row(item, true)) : null}
      {open && shown.length < before.length ? (
        <Button quiet label="Show all" onPress={() => setAll(true)} />
      ) : null}
    </View>
  );
}

/** A read's or a book club's meetings and polls. In a read its leaders add one; in a book club, whoever the club lets. */
export function MeetingsPollsSection({
  readId,
  meetings,
  polls,
  leads,
  owner,
  member,
  canMeet = leads,
  canPoll = leads,
}: {
  readId: string;
  meetings: W.ReadMeeting[];
  polls: W.ReadPoll[];
  leads: boolean;
  /** The leader, whom money is paid to. */
  owner: boolean;
  /** In a book club: the reader, who may close a poll they started. */
  member?: string | null;
  /** May schedule a meeting, and start a poll. */
  canMeet?: boolean;
  canPoll?: boolean;
}) {
  const club = member !== undefined;
  // The poll's form, or the meeting's, which a date poll's winner opens on its date.
  const [form, setForm] = useState<"poll" | { startsAt: number | null } | null>(null);
  const { upcoming, past } = splitMeetings(meetings, useNow());
  const done = () => setForm(null);

  return (
    <>
      <Section
        title="Meetings"
        none="No meetings scheduled."
        add={
          canMeet ? { label: "New meeting", onPress: () => setForm({ startsAt: null }) } : undefined
        }
        now={upcoming}
        before={past}
        beforeLabel="Past meetings"
        row={(m, over) => (
          <MeetingCard key={m.id} readId={readId} m={m} past={over} owner={owner} />
        )}
      />
      <Section
        title="Polls"
        none="No open polls."
        add={canPoll ? { label: "New poll", onPress: () => setForm("poll") } : undefined}
        now={polls.filter((p) => !p.isClosed)}
        before={polls.filter((p) => p.isClosed)}
        beforeLabel="Closed polls"
        row={(p) => (
          <PollCard
            // A vote cast on another screen arrives as a new `myVote`: the ballot starts again from it.
            key={`${p.id} ${(p.myVote ?? []).join()}`}
            readId={readId}
            poll={p}
            mayClose={leads || (club && p.createdBy === member)}
            clubId={leads && club ? readId : undefined}
            onPlan={(startsAt) => setForm({ startsAt })}
          />
        )}
      />
      {form === "poll" ? <PollForm readId={readId} club={club} onDone={done} /> : null}
      {form && form !== "poll" ? (
        <MeetingForm readId={readId} startsAt={form.startsAt} onDone={done} />
      ) : null}
    </>
  );
}
