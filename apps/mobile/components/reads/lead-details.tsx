// A read's own fields, its join link, and the ways it ends. The leader changes everything; a co-leader the About text.
import {
  useAskRefunds,
  useCancelRead,
  useDeleteRead,
  useFinishRead,
  usePauseRead,
  useRotateInviteCode,
  useStartNextRead,
  useUpdateRead,
} from "@foxing/client";
import {
  ENDING_LABELS,
  endingWords,
  leadFacts,
  type ReadEnding,
  readEndings,
  type LeaderPage,
} from "@foxing/client/lead";
import { useInviteBox } from "@foxing/client/book-clubs";
import { codePicture } from "@foxing/client/code-picture";
import type { UpdateReadInput } from "@foxing/types";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { Check, Heading, Line, Problem, TextField, confirmAct } from "@/components/ui/form-parts";
import { AboutField, ReadFields } from "@/components/reads/read-fields";
import { Button } from "@/components/ui/button";
import { changedFields, fieldsOfRead, fieldsProblem } from "@foxing/client/read-form";
import { shareText } from "@/lib/share-file";
import { webPage } from "@/lib/web-url";

type Props = { page: LeaderPage; isLeader: boolean };

function DetailsForm({ page, isLeader }: Props) {
  const { read } = page;
  const update = useUpdateRead();
  const [fields, setFields] = useState(() => fieldsOfRead(read));
  // What the form was filled with, then what it last saved.
  const [seeded, setSeeded] = useState(fields);
  const [moveZone, setMoveZone] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const typed = (next: typeof fields) => {
    setSaved(false);
    setFields(next);
  };

  async function save() {
    setSaved(false);
    const wrong = isLeader ? fieldsProblem(fields) : null;
    setProblem(wrong);
    if (wrong) return;
    const about = fields.about.trim() || null;
    const changed: UpdateReadInput = isLeader
      ? { ...changedFields(fields, seeded), ...(moveZone && { timezone: zone }) }
      : about === (seeded.about.trim() || null)
        ? {}
        : { about };
    // Nothing changed is already saved.
    if (Object.keys(changed).length === 0 || (await update.run({ readId: read.id, ...changed }))) {
      setSeeded(fields);
      setMoveZone(false);
      setSaved(true);
    }
  }

  return (
    <View style={{ gap: 16 }}>
      {isLeader ? (
        <ReadFields
          fields={fields}
          onChange={typed}
          read={read}
          bookFixed={!!read.publishedAt}
          hasChapters={page.chapters.length > 0}
        />
      ) : (
        <AboutField about={fields.about} onChange={(about) => typed({ ...fields, about })} />
      )}
      {isLeader && zone !== read.timezone ? (
        <Check
          label={`Move the read to my time zone, ${zone.replaceAll("_", " ")}`}
          on={moveZone}
          onChange={setMoveZone}
        />
      ) : null}
      {isLeader && page.chapters.length > 0 ? (
        <Line tone="dim" size={12}>
          A new first day, time, pace or zone does not move chapters that already have a date: use
          "Set the dates from the pace" under Schedule. Turning on self-paced in a published read
          opens every chapter at once.
        </Line>
      ) : null}
      <View className="flex-row items-center" style={{ gap: 12 }}>
        <Button
          label={update.pending ? "Saving…" : "Save"}
          disabled={update.pending}
          onPress={() => void save()}
        />
        {saved ? <Line tone="dim">Saved.</Line> : null}
      </View>
      <Problem error={problem ?? update.error} />
    </View>
  );
}

function CodePicture({ link, name }: { link: string; name: string }) {
  const { size, path } = codePicture(link);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`A code picture that opens the join link for ${name}`}
    >
      <Svg width={192} height={192} viewBox={`0 0 ${size} ${size}`}>
        <Rect width={size} height={size} fill="#fff" />
        <Path d={path} fill="#000" />
      </Svg>
    </View>
  );
}

/** The link that lets people in, a read's or a book club's (`readId` is then the club's id). */
export function JoinLink({
  readId,
  name,
  code,
  isLeader,
}: {
  readId: string;
  /** The read's or the club's name, for the picture's label. */
  name: string;
  /** Null while the link lets nobody in. */
  code: string | null;
  isLeader: boolean;
}) {
  const rotate = useRotateInviteCode();
  const invite = useInviteBox(readId);
  const [picture, setPicture] = useState(false);
  if (!code) return null;
  const link = webPage(`join/${code}`);
  return (
    <View style={{ gap: 8 }}>
      <Heading>Join link</Heading>
      <Line tone="strong" style={{ flexShrink: 1 }}>
        {link}
      </Line>
      <View className="flex-row flex-wrap" style={{ gap: 10 }}>
        <Button label="Share" onPress={() => shareText(link)} />
        <Button
          label={picture ? "Hide the code picture" : "Show a code picture to scan"}
          quiet
          onPress={() => setPicture(!picture)}
        />
        {isLeader ? (
          <Button
            label="Make a new link"
            quiet
            disabled={rotate.pending}
            onPress={() =>
              confirmAct({
                title: "Make a new link?",
                body: ["The link you have sent stops working at once."],
                action: "Make a new link",
                cancelLabel: "Keep this one",
                destructive: true,
                perform: () => rotate.fire({ readId }),
              })
            }
          />
        ) : null}
      </View>
      {isLeader ? <Line tone="dim">A new link stops the old one working.</Line> : null}
      <Problem error={rotate.error} />
      {picture ? <CodePicture link={link} name={name} /> : null}
      <TextField
        label="Invite by username"
        placeholder="ann, bob"
        autoCapitalize="none"
        value={invite.text}
        onChangeText={invite.setText}
      />
      <Button
        label={invite.label}
        quiet
        disabled={invite.disabled}
        onPress={() => void invite.send()}
      />
      {invite.said ? <Line>{invite.said}</Line> : null}
      <Problem error={invite.error} />
    </View>
  );
}

function Pause({ readId }: { readId: string }) {
  const pause = usePauseRead();
  const [days, setDays] = useState("7");
  const [paused, setPaused] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function onPause() {
    setPaused(false);
    const count = /^\d+$/.test(days.trim()) ? Number(days.trim()) : 0;
    setProblem(count >= 1 && count <= 365 ? null : "Days is a number from 1 to 365.");
    if (count < 1 || count > 365) return;
    if (await pause.run({ readId, days: count })) setPaused(true);
  }

  return (
    <View style={{ gap: 8 }}>
      <Heading>Pause</Heading>
      <Line>Every chapter that has not opened moves later, and the readers are told.</Line>
      <TextField
        short
        label="Days"
        keyboardType="number-pad"
        maxLength={3}
        value={days}
        onChangeText={setDays}
      />
      <Button
        label={pause.pending ? "Moving…" : "Move the dates"}
        quiet
        disabled={pause.pending}
        onPress={() => void onPause()}
      />
      {paused ? <Line tone="dim">Moved.</Line> : null}
      <Problem error={problem ?? pause.error} />
    </View>
  );
}

/** "Start the next read with these people": a draft that invites every seat of this one. */
function NextRead({ page }: { page: LeaderPage }) {
  const router = useRouter();
  const next = useStartNextRead();
  const [title, setTitle] = useState("");

  async function start() {
    const made = await next.run({ readId: page.read.id, title: title.trim() });
    if (made) router.push(`/reads/${made.read.id}/lead`);
  }

  return (
    <View style={{ gap: 8 }}>
      <Heading>Start the next read with these people</Heading>
      <Line>A new draft. Everyone with a seat here is invited to it when you publish.</Line>
      <TextField label="Its title" maxLength={120} value={title} onChangeText={setTitle} />
      <Button
        label={next.pending ? "Starting…" : "Start the draft"}
        quiet
        disabled={next.pending || !title.trim()}
        onPress={() => void start()}
      />
      <Problem error={next.error} />
    </View>
  );
}

/** Finish and cancel end a published read; a draft is deleted. */
function Endings({ page }: { page: LeaderPage }) {
  const { read } = page;
  const router = useRouter();
  const finish = useFinishRead();
  const cancel = useCancelRead();
  const remove = useDeleteRead();
  const writes = [finish, cancel, remove];
  const refunds = useAskRefunds();

  async function ask(kind: ReadEnding) {
    const due =
      kind === "delete"
        ? null
        : await refunds(read.id, kind === "cancel" ? "canceled" : "finished");
    confirmAct({
      ...endingWords(kind, read, due),
      cancelLabel: "Keep it",
      destructive: kind !== "finish",
      perform: () => void perform(kind),
    });
  }

  async function perform(ending: ReadEnding) {
    for (const w of writes) w.reset();
    const readId = read.id;
    if (ending === "finish") finish.fire({ readId });
    if (ending === "cancel") cancel.fire({ readId });
    if (ending === "delete" && (await remove.run({ readId }))) router.replace("/(tabs)/reads");
  }

  return (
    <View style={{ gap: 8 }}>
      <Heading>End</Heading>
      <View className="flex-row flex-wrap" style={{ gap: 10 }}>
        {readEndings(read).map((kind) => (
          <Button
            key={kind}
            label={ENDING_LABELS[kind]}
            quiet
            disabled={writes.some((w) => w.pending)}
            onPress={() => void ask(kind)}
          />
        ))}
      </View>
      <Problem error={finish.error ?? cancel.error ?? remove.error} />
    </View>
  );
}

export function LeadDetails({ page, isLeader }: Props) {
  const { pauses, ends, continues, joinCode } = leadFacts(page);
  return (
    <View style={{ gap: 32 }}>
      <DetailsForm page={page} isLeader={isLeader} />
      <JoinLink readId={page.read.id} name={page.read.title} code={joinCode} isLeader={isLeader} />
      {pauses ? <Pause readId={page.read.id} /> : null}
      {ends ? <Endings page={page} /> : null}
      {continues ? <NextRead page={page} /> : null}
    </View>
  );
}
