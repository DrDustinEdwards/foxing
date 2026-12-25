// One meeting: when and where, who hosts, who is coming and what they bring, the waiting list, and the way into its own thread. The
// people who run it change it and tick who came; its host cannot call it off.
import { MONEY_OPEN } from "@foxing/client/not-open";
import { useCancelMeeting, useMarkAttended, useMeetingThread, useRsvp } from "@foxing/client";
import {
  answeredLines,
  meetingAnswers,
  meetingLine,
  meetingPlace,
  placesLine,
  WAITLISTED_WORDS,
} from "@foxing/client/talk-words";
import type { ReadMeeting, RsvpAnswer } from "@foxing/types";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking, View } from "react-native";
import { DiscussionStarterSheet } from "@/components/reads/discussion-starter-sheet";
import { Check, confirmAct, Line, Problem, TextField, whenText } from "@/components/ui/form-parts";
import { MeetingForm } from "@/components/reads/meeting-form";
import { MeetingMoney } from "@/components/reads/meeting-money";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { RoomEntry } from "@/components/video/room-entry";
import { shareFromApi } from "@/lib/share-file";
import { webUrlOrNull } from "@/lib/web-url";
import { CARD } from "@/components/ui/card";

/** The meeting as a calendar file, handed to whichever calendar the reader picks. */
const toCalendar = (m: ReadMeeting) =>
  shareFromApi(`/meetings/${m.id}.ics`, "text/calendar", "Add to calendar");

/** What the reader brings, kept as they type until they save it. */
function Bringing({
  m,
  save,
  busy,
}: {
  m: ReadMeeting;
  save: (text: string) => void;
  busy: boolean;
}) {
  const [text, setText] = useState(m.myBringing ?? "");
  const changed = text.trim() !== (m.myBringing ?? "");
  return (
    <View style={{ gap: 6 }}>
      <TextField label="Bringing something?" maxLength={200} value={text} onChangeText={setText} />
      {changed ? <Button quiet label="Save" disabled={busy} onPress={() => save(text)} /> : null}
    </View>
  );
}

/** Going, maybe, or not, and that the reader is on the waiting list. */
export function Answers({
  m,
  owner,
  answer,
}: {
  m: ReadMeeting;
  owner?: boolean;
  answer: (status: RsvpAnswer) => void;
}) {
  return (
    <>
      <View className="flex-row flex-wrap" style={{ gap: 6 }}>
        {meetingAnswers(m, owner).map((a) => (
          <Pill
            onCard
            key={a.status}
            label={a.label}
            active={a.mine}
            onPress={() => answer(a.status)}
          />
        ))}
      </View>
      {m.myRsvp === "waitlisted" ? <Line>{WAITLISTED_WORDS}</Line> : null}
    </>
  );
}

export function MeetingCard({
  readId,
  m,
  past,
  owner,
  named,
}: {
  readId: string;
  m: ReadMeeting;
  past: boolean;
  /** The leader, whom a price is paid to. */
  owner: boolean;
  /** Its title and time are already said over it. */
  named?: boolean;
}) {
  const router = useRouter();
  const rsvp = useRsvp();
  const cancel = useCancelMeeting();
  const attended = useMarkAttended();
  const thread = useMeetingThread();
  const [sheet, setSheet] = useState<"change" | "questions" | null>(null);
  const [calendarFailed, setCalendarFailed] = useState(false);
  const at = { readId, meetingId: m.id };
  const link = webUrlOrNull(m.locationUrl);
  const place = meetingPlace(m);
  const facts = meetingLine(m);
  const { discusses } = m;

  async function talk() {
    const threadId = m.threadId ?? (await thread.run(at))?.threadId;
    if (threadId) router.push(`/reads/thread/${threadId}`);
  }
  const callOff = (scope?: "following") =>
    confirmAct({
      title: scope ? "Call off this meeting and the later ones?" : "Call off this meeting?",
      body: ["Everyone who answered is told."],
      action: "Call off",
      cancelLabel: "Keep it",
      destructive: true,
      perform: () => cancel.fire({ ...at, scope }),
    });

  return (
    <View className={`${CARD} p-3 mb-2`} style={{ gap: 8 }}>
      <View>
        {named ? null : (
          <Line tone="strong" size={15}>
            {m.title}
          </Line>
        )}
        {named && !m.endDate ? null : (
          <Line tone="dim">
            {whenText(m.meetingDate)}
            {m.endDate ? ` to ${whenText(m.endDate)}` : ""}
          </Line>
        )}
        {facts ? <Line tone="dim">{facts}</Line> : null}
        {place ? <Line>{place}</Line> : null}
        {m.description ? <Line style={{ marginTop: 4 }}>{m.description}</Line> : null}
      </View>

      {m.isCancelled ? (
        <Line tone="dim">Called off</Line>
      ) : (
        <>
          {past ? null : m.videoRoom ? (
            <RoomEntry meetingId={m.id} />
          ) : link ? (
            <Button label="Join the video call" link onPress={() => void Linking.openURL(link)} />
          ) : null}
          {past ? null : (
            <>
              <Answers m={m} owner={owner} answer={(status) => rsvp.fire({ ...at, status })} />
              {m.myRsvp === "going" ? (
                <Bringing
                  key={m.myBringing}
                  m={m}
                  busy={rsvp.pending}
                  save={(bringing) => rsvp.fire({ ...at, status: "going", bringing })}
                />
              ) : null}
            </>
          )}
          <View>
            <Line tone="dim">{placesLine(m)}</Line>
            {answeredLines(m).map((words) => (
              <Line key={words}>{words}</Line>
            ))}
          </View>
          {past && m.canChange && m.going.length + m.maybe.length > 0 ? (
            <View>
              <Line>Who came?</Line>
              {[...m.going, ...m.maybe].map((p) => (
                <Check
                  key={p.id}
                  label={p.name}
                  on={!!p.attended}
                  onChange={(came) => attended.fire({ ...at, userId: p.id, attended: came })}
                />
              ))}
            </View>
          ) : null}
          {MONEY_OPEN ? <MeetingMoney m={m} owner={owner} /> : null}
          <View className="flex-row flex-wrap" style={{ gap: 8 }}>
            <Button
              quiet
              label="Get ready for it"
              onPress={() => router.push(`/meetings/${m.id}`)}
            />
            <Button
              quiet
              label={m.threadId ? "Open its thread" : "Start its thread"}
              disabled={thread.pending}
              onPress={() => void talk()}
            />
            {past ? null : (
              <Button
                quiet
                label="Add to calendar"
                onPress={() => {
                  setCalendarFailed(false);
                  toCalendar(m).catch(() => setCalendarFailed(true));
                }}
              />
            )}
            {discusses?.canDraft && discusses.bookId ? (
              <Button quiet label="Draft questions" onPress={() => setSheet("questions")} />
            ) : null}
            {m.canChange ? (
              <Button quiet label="Change" onPress={() => setSheet("change")} />
            ) : null}
            {m.canCallOff ? (
              <>
                {past ? null : (
                  <Button
                    quiet
                    label="Call off"
                    disabled={cancel.pending}
                    onPress={() => callOff()}
                  />
                )}
                {m.repeat && !past ? (
                  <Button
                    quiet
                    label="Call off this and the later ones"
                    disabled={cancel.pending}
                    onPress={() => callOff("following")}
                  />
                ) : null}
              </>
            ) : null}
          </View>
        </>
      )}
      <Problem
        error={
          calendarFailed
            ? "The calendar file did not load. Try again."
            : (rsvp.error ?? cancel.error ?? attended.error ?? thread.error)
        }
      />
      {sheet === "change" ? (
        <MeetingForm readId={readId} meeting={m} onDone={() => setSheet(null)} />
      ) : null}
      {discusses?.bookId ? (
        <DiscussionStarterSheet
          visible={sheet === "questions"}
          readId={discusses.readId}
          bookId={discusses.bookId}
          chapterId={discusses.toChapterId}
          meeting={{ ...at, fromChapterId: discusses.fromChapterId }}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </View>
  );
}
