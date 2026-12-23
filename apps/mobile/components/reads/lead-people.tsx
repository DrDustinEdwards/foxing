// Who is in the read and who is asking: the leaders let people in, mute or remove them; the leader alone names co-leaders, hands
// the read over and sees the emails readers chose to share. A book club's members are the same list, with the club's id.
import { personName } from "@foxing/client/read-words";
import { SEAT_LISTS, SEAT_ROLE, useLeadPeople } from "@foxing/client/lead";
import { progressWords } from "@foxing/client/talk-words";
import type { ReadPerson } from "@foxing/types";
import { useState } from "react";
import { View } from "react-native";
import { LeadEmails } from "@/components/lead/lead-emails";
import {
  Line,
  Problem,
  TextField,
  confirmAct,
  useNow,
  whenText,
  ShowMore,
} from "@/components/reads/lead-ui";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";

const nameOf = (p: ReadPerson) => personName(p.profile);

/** Removing asks why, which an alert cannot: the reason is kept with the read. */
function RemoveSheet({
  person,
  club,
  pending,
  onClose,
  onRemove,
}: {
  person: ReadPerson | null;
  club: boolean;
  pending: boolean;
  onClose: () => void;
  onRemove: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const name = person ? nameOf(person) : "this reader";
  // A reason typed for one reader is never left in the box for the next.
  const close = () => {
    setReason("");
    onClose();
  };
  return (
    <SheetScaffold
      visible={person !== null}
      onClose={close}
      variant="bottom"
      title={`Remove ${name}?`}
      accessibilityLabel={`Remove ${name}?`}
      closeLabel="Keep them"
      contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}
    >
      <Line>
        {club
          ? "They leave the club and the books it is reading at once, and cannot join again unless you lift the ban."
          : "They lose the book, the notes and the talk at once, and cannot join again unless you lift the ban."}
      </Line>
      {club ? null : <Line>A paying reader is refunded for the chapters that had not opened.</Line>}
      <TextField
        label="Why"
        help={`Kept with the ${club ? "club" : "read"}. The reader is not shown it.`}
        maxLength={500}
        value={reason}
        onChangeText={setReason}
      />
      <View className="flex-row" style={{ gap: 10 }}>
        <Button
          label="Remove"
          disabled={pending}
          onPress={() => {
            onRemove(reason.trim());
            setReason("");
          }}
        />
        <Button label="Keep them" quiet onPress={close} />
      </View>
    </SheetScaffold>
  );
}

export function LeadPeople({
  page,
  club = false,
  isLeader,
  viewerId,
}: {
  /** A read's page, or as much of a book club's: its id and how many are waiting. */
  page: { read: { id: string }; leading: { waiting: number }; chapters: readonly unknown[] };
  /** The people are a book club's members. */
  club?: boolean;
  isLeader: boolean;
  viewerId: string | null;
}) {
  const readId = page.read.id;
  const total = page.chapters.length;
  const what = club ? "club" : "read";
  const now = useNow();
  const [removing, setRemoving] = useState<ReadPerson | null>(null);
  const { status, setStatus, list, people, pending, error, ban, handOver, actions } = useLeadPeople(
    {
      page,
      club,
      isLeader,
      viewerId,
      now,
      ask(act, p) {
        if (act === "remove") return setRemoving(p);
        const name = nameOf(p);
        confirmAct({
          title: `Hand the ${what} over to ${name}?`,
          body: [
            `${name} becomes its leader and you become a co-leader.`,
            "Only they can hand it back.",
          ],
          action: "Hand it over",
          cancelLabel: "Keep leading",
          destructive: true,
          perform: () => handOver.fire({ readId, userId: p.userId }),
        });
      },
    },
  );

  function facts(p: ReadPerson, at: number): string {
    if (!p.leading) return "";
    if (status === "active" || status === "past_due") {
      const last = p.leading.lastFinishedAt
        ? `, the last ${whenText(p.leading.lastFinishedAt)}`
        : "";
      const muted = p.leading.mutedUntil && p.leading.mutedUntil > now ? " · muted" : "";
      if (club) return [progressWords(p), muted && "muted"].filter(Boolean).join(" · ");
      return `${p.leading.chaptersFinished} of ${total} chapters finished${last}${muted}`;
    }
    if (status === "banned") return p.leading.banReason ?? "";
    if (!p.leading.requestedAt) return "";
    const asked = whenText(p.leading.requestedAt);
    return status === "waitlisted" ? `${at + 1} in line, since ${asked}` : `Asked ${asked}`;
  }

  return (
    <View style={{ gap: 14 }}>
      <View accessibilityLabel="Show" className="flex-row flex-wrap" style={{ gap: 8 }}>
        {SEAT_LISTS.map((l) => (
          <Pill
            key={l.value}
            label={l.label}
            active={status === l.value}
            onPress={() => setStatus(l.value)}
          />
        ))}
      </View>
      {people.length === 0 ? (
        <Line tone="dim" size={14}>
          {list.isPending
            ? "Loading..."
            : list.isError
              ? "The list did not load. Pull down to try again."
              : "Nobody."}
        </Line>
      ) : (
        people.map((p, i) => {
          const line = facts(p, i);
          return (
            <View
              key={p.userId}
              className="border-b border-border-subtle-light dark:border-border-subtle-dark"
              style={{ gap: 8, paddingBottom: 12 }}
            >
              <View className="flex-row items-center" style={{ gap: 10 }}>
                <Avatar profile={p.profile} size={32} />
                <View style={{ flex: 1 }}>
                  <Line tone="strong" size={15}>
                    {nameOf(p)}
                    {SEAT_ROLE[p.role] ? (
                      <Line tone="dim" size={15}>{` · ${SEAT_ROLE[p.role]}`}</Line>
                    ) : null}
                  </Line>
                  {line ? <Line tone="dim">{line}</Line> : null}
                  {p.leading?.answers.map((a) => (
                    <Line key={a.question}>
                      <Line tone="dim">{a.question}</Line> {a.answer}
                    </Line>
                  ))}
                </View>
              </View>
              <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                {actions(p).map((a) => (
                  <Button
                    key={a.label}
                    label={a.label}
                    quiet
                    disabled={pending}
                    accessibilityLabel={`${a.label}: ${nameOf(p)}`}
                    onPress={() => a.run()}
                  />
                ))}
              </View>
            </View>
          );
        })
      )}
      <ShowMore list={list} />
      <Problem error={error} />

      {isLeader && !club ? <LeadEmails readId={readId} /> : null}

      <RemoveSheet
        person={removing}
        club={club}
        pending={ban.pending}
        onClose={() => setRemoving(null)}
        onRemove={(reason) => {
          if (removing) ban.fire({ readId, userId: removing.userId, reason: reason || undefined });
          setRemoving(null);
        }}
      />
    </View>
  );
}
