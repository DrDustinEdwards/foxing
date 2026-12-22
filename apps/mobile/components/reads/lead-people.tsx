// Who is in the read and who is asking: the leaders let people in, mute or remove them; the leader alone names co-leaders, hands
// the read over and sees the emails readers chose to share.
import {
  personName,
  useApproveSeat,
  useBanSeat,
  useDeclineSeat,
  useHandOverRead,
  useMuteSeat,
  useReadPeople,
  useSetSeatRole,
  useUnbanSeat,
} from "@foxing/client";
import type { ReadPerson, SeatStatus } from "@foxing/types";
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
import type { LeaderPage } from "@/lib/read-form";

const LISTS: { value: SeatStatus; label: string }[] = [
  { value: "active", label: "With a seat" },
  { value: "requested", label: "Asking to join" },
  { value: "waitlisted", label: "On the waiting list" },
  { value: "invited", label: "Invited" },
  { value: "pending_payment", label: "Yet to pay" },
  { value: "past_due", label: "Payment problem" },
  { value: "banned", label: "Removed" },
];

const ROLE = { owner: "Leader", moderator: "Co-leader", member: "" };
const nameOf = (p: ReadPerson) => personName(p.profile);

/** Removing asks why, which an alert cannot: the reason is kept with the read. */
function RemoveSheet({
  person,
  pending,
  onClose,
  onRemove,
}: {
  person: ReadPerson | null;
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
        They lose the book, the notes and the talk at once, and cannot join again unless you lift
        the ban.
      </Line>
      <Line>A paying reader is refunded for the chapters that had not opened.</Line>
      <TextField
        label="Why"
        help="Kept with the read. The reader is not shown it."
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
  isLeader,
  viewerId,
}: {
  page: LeaderPage;
  isLeader: boolean;
  viewerId: string | null;
}) {
  const readId = page.read.id;
  const total = page.chapters.length;
  const [status, setStatus] = useState<SeatStatus>(
    page.leading.waiting > 0 ? "requested" : "active",
  );
  const list = useReadPeople(readId, status);
  const people = list.data?.pages.flatMap((p) => p.people) ?? [];
  const now = useNow();
  const [removing, setRemoving] = useState<ReadPerson | null>(null);

  const approve = useApproveSeat();
  const decline = useDeclineSeat();
  const ban = useBanSeat();
  const unban = useUnbanSeat();
  const mute = useMuteSeat();
  const role = useSetSeatRole();
  const handOver = useHandOverRead();
  const writes = [approve, decline, ban, unban, mute, role, handOver];
  const pending = writes.some((w) => w.pending);
  /** One act at a time: an earlier act's error does not stay beside a later one that worked. */
  const fresh = (act: () => void) => () => {
    for (const w of writes) w.reset();
    act();
  };

  function actions(p: ReadPerson) {
    const seat = { readId, userId: p.userId };
    const state = p.leading?.status;
    if (state === "requested" || state === "waitlisted") {
      return [
        { label: "Let in", run: fresh(() => approve.fire(seat)) },
        { label: "Decline", run: fresh(() => decline.fire(seat)) },
      ];
    }
    if (state === "banned") return [{ label: "Lift the ban", run: fresh(() => unban.fire(seat)) }];
    // Nobody acts on the leader or on themselves, and a co-leader not on another co-leader.
    if (p.role === "owner" || p.userId === viewerId) return [];
    if (p.role === "moderator" && !isLeader) return [];
    const muted = (p.leading?.mutedUntil ?? 0) > now;
    const name = nameOf(p);
    const askHandOver = fresh(() =>
      confirmAct({
        title: `Hand the read over to ${name}?`,
        body: [
          `${name} becomes its leader and you become a co-leader.`,
          "Only they can hand it back.",
        ],
        action: "Hand it over",
        cancelLabel: "Keep leading",
        destructive: true,
        perform: () => handOver.fire(seat),
      }),
    );
    return [
      ...(isLeader && state === "active"
        ? [
            p.role === "moderator"
              ? { label: "Make a reader", run: fresh(() => role.fire({ ...seat, role: "member" })) }
              : {
                  label: "Make co-leader",
                  run: fresh(() => role.fire({ ...seat, role: "moderator" })),
                },
            { label: "Hand over the read", run: askHandOver },
          ]
        : []),
      muted
        ? { label: "Unmute", run: fresh(() => mute.fire({ ...seat, minutes: 0 })) }
        : {
            label: "Mute for a week",
            run: fresh(() => mute.fire({ ...seat, minutes: 7 * 24 * 60 })),
          },
      { label: "Remove", run: fresh(() => setRemoving(p)) },
    ];
  }

  function facts(p: ReadPerson): string {
    if (!p.leading) return "";
    if (status === "active" || status === "past_due") {
      const last = p.leading.lastFinishedAt
        ? `, the last ${whenText(p.leading.lastFinishedAt)}`
        : "";
      const muted = p.leading.mutedUntil && p.leading.mutedUntil > now ? " · muted" : "";
      return `${p.leading.chaptersFinished} of ${total} chapters finished${last}${muted}`;
    }
    if (status === "banned") return p.leading.banReason ?? "";
    return p.leading.requestedAt ? `Asked ${whenText(p.leading.requestedAt)}` : "";
  }

  return (
    <View style={{ gap: 14 }}>
      <View accessibilityLabel="Show" className="flex-row flex-wrap" style={{ gap: 8 }}>
        {LISTS.map((l) => (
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
        people.map((p) => {
          const line = facts(p);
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
                    {ROLE[p.role] ? <Line tone="dim" size={15}>{` · ${ROLE[p.role]}`}</Line> : null}
                  </Line>
                  {line ? <Line tone="dim">{line}</Line> : null}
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
                    onPress={a.run}
                  />
                ))}
              </View>
            </View>
          );
        })
      )}
      <ShowMore list={list} />
      <Problem error={writes.find((w) => w.error)?.error ?? null} />

      {isLeader ? <LeadEmails readId={readId} /> : null}

      <RemoveSheet
        person={removing}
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
