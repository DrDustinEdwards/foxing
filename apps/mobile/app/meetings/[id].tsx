import { keys, useReadLive, useReadPage, useRsvp, useUpdateMeeting } from "@foxing/client";
import { useMeetingPrep, useSetHost } from "@foxing/client/book-clubs";
import { personName } from "@foxing/client/read-words";
import { meetingPlace, placesLine, readyWords, turnWords } from "@foxing/client/talk-words";
import type { MeetingPrep, MeetingPrepChapter } from "@foxing/types";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Linking, View } from "react-native";
import { HeldBack } from "@/components/reads/held-back";
import { Heading, Line, Problem, useNow, whenText } from "@/components/reads/lead-ui";
import { Answers } from "@/components/reads/meeting-card";
import { MeetingMoney } from "@/components/reads/meeting-money";
import { NoteList, type NotePlace } from "@/components/reads/note-list";
import { ReadFrame } from "@/components/reads/read-frame";
import { Button } from "@/components/ui/button";
import { RoomEntry } from "@/components/video/room-entry";
import { authClient } from "@/lib/api";
import { webUrlOrNull } from "@/lib/web-url";

const WEEK = 7 * 86_400_000;

/** One meeting: the answer, how many have read far enough, whose turn it is to host, and the notes on its chapters, gathered. */
export default function MeetingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const prep = useMeetingPrep(id ?? "");
  useReadLive(prep.data?.read?.id ?? null);
  return (
    <ReadFrame
      query={prep}
      notFound="We couldn't find that meeting."
      title={(page) => page.place.name}
      refresh={[keys.readPages]}
      keyboard
    >
      {(page) => (
        <View style={{ gap: 20 }}>
          <Facts page={page} />
          <Ready page={page} />
          <HostTurn page={page} />
          {page.read ? (
            <Chapters read={page.read} chapters={page.chapters} />
          ) : (
            <Line tone="dim">
              This meeting names no chapters. Whoever set it can choose the chapters it discusses,
              and the notes on them gather here.
            </Line>
          )}
        </View>
      )}
    </ReadFrame>
  );
}

function Facts({ page }: { page: MeetingPrep }) {
  const router = useRouter();
  const rsvp = useRsvp();
  const now = useNow();
  const m = page.meeting;
  const place = meetingPlace(m);
  const link = webUrlOrNull(m.locationUrl);
  const past = (m.endDate ?? m.meetingDate) < now;
  return (
    <View style={{ gap: 8 }}>
      <Heading>{m.title}</Heading>
      <Line tone="dim">
        {[
          m.isCancelled && "Called off",
          whenText(m.meetingDate),
          place,
          m.host && `Hosted by ${m.host.name}`,
        ]
          .filter(Boolean)
          .join(" · ")}
      </Line>
      {m.description ? <Line>{m.description}</Line> : null}
      {m.isCancelled || past ? null : (
        <>
          {m.videoRoom ? (
            <RoomEntry meetingId={m.id} />
          ) : link ? (
            <Button label="Join the video call" onPress={() => void Linking.openURL(link)} />
          ) : null}
          <Answers
            m={m}
            owner={page.owner}
            answer={(status) => rsvp.fire({ readId: page.read?.id ?? "", meetingId: m.id, status })}
          />
          <Line tone="dim">{placesLine(m)}</Line>
          <MeetingMoney m={m} owner={page.owner} />
          <Problem error={rsvp.error} />
        </>
      )}
      <Line
        tone="link"
        onPress={() =>
          router.push(
            `/${page.place.kind === "club" ? "clubs" : "reads"}/${page.place.slug}` as never,
          )
        }
      >
        Go to {page.place.name}
      </Line>
    </View>
  );
}

/** For whoever may change the meeting, one press gives everyone another week. */
function Ready({ page: { meeting: m, ready, read } }: { page: MeetingPrep }) {
  const move = useUpdateMeeting();
  const now = useNow();
  if (!ready) return null;
  const mayMove = m.canChange && !m.isCancelled && m.meetingDate > now && ready.finished < ready.of;
  return (
    <View style={{ gap: 8 }}>
      <Line size={15}>{readyWords(ready)}</Line>
      {mayMove ? (
        <>
          <Button
            quiet
            label="Move it a week later"
            disabled={move.pending}
            onPress={() =>
              move.fire({
                readId: read?.id ?? "",
                meetingId: m.id,
                meetingDate: m.meetingDate + WEEK,
              })
            }
          />
          <Line tone="dim">Everyone who has not said no is told the new date.</Line>
        </>
      ) : null}
      <Problem error={move.error} />
    </View>
  );
}

/** Anyone may take the turn, and whoever may change the meeting gives it on. */
function HostTurn({ page: { meeting: m, nextHost } }: { page: MeetingPrep }) {
  const host = useSetHost();
  const viewerId = authClient.useSession().data?.user.id;
  if (!nextHost) return null;
  const mine = nextHost.id === viewerId;
  return (
    <View style={{ gap: 8 }}>
      <Line size={15}>{turnWords(nextHost, mine)}</Line>
      <View className="flex-row flex-wrap" style={{ gap: 8 }}>
        {m.canChange && !mine ? (
          <Button
            quiet
            label={`Give ${nextHost.name} the turn`}
            disabled={host.pending}
            onPress={() => host.fire({ meetingId: m.id, userId: nextHost.id })}
          />
        ) : null}
        <Button
          quiet
          label="I'll host"
          disabled={host.pending}
          onPress={() => host.fire({ meetingId: m.id })}
        />
      </View>
      <Problem error={host.error} />
    </View>
  );
}

function Chapters({
  read,
  chapters,
}: {
  read: NonNullable<MeetingPrep["read"]>;
  chapters: MeetingPrepChapter[];
}) {
  const viewerId = authClient.useSession().data?.user.id ?? null;
  const seat = useReadPage(read.id).data;
  const leads = seat?.view === "seat" && seat.leading !== null;
  return chapters.map((item) => (
    <Chapter
      key={item.chapter.chapterId}
      item={item}
      place={{
        readId: read.id,
        bookId: read.bookId,
        chapterId: item.chapter.chapterId,
        viewerId,
        leads,
        canReply: item.chapter.gate.group && item.chapter.gate.write,
      }}
    />
  ));
}

/** What was shared on one chapter, open as far as the reader has read. */
function Chapter({ item, place }: { item: MeetingPrepChapter; place: NotePlace }) {
  const router = useRouter();
  const { chapter, leaderNotes, groupNotes, talk } = item;
  const open = () => router.push(`/reads/${place.readId}/chapters/${chapter.chapterId}` as never);
  return (
    <View style={{ gap: 8 }}>
      <Heading>{chapter.title}</Heading>
      <Line tone="dim">
        {chapter.finishedAt ? "You have finished it · " : ""}
        {chapter.finishedCount} finished
      </Line>
      {!chapter.gate.guidance ? (
        <Line tone="dim">This chapter has not opened yet.</Line>
      ) : (
        <>
          {leaderNotes ? <NoteList notes={leaderNotes} place={place} /> : null}
          {groupNotes ? (
            <>
              <NoteList notes={groupNotes} place={place} />
              {groupNotes.length || leaderNotes?.length ? null : (
                <Line tone="dim">Nobody has shared a note on this chapter yet.</Line>
              )}
              {talk?.map((p) => (
                <Line key={p.id}>
                  {p.hasSpoiler ? "A post that gives something away" : p.content} ·{" "}
                  {personName(p.author)}
                </Line>
              ))}
              <Line tone="link" onPress={open}>
                {item.moreNotes ? "More notes and the talk" : "Answer on the chapter's page"}
              </Line>
            </>
          ) : (
            <>
              <Line tone="link" onPress={open}>
                Go to the chapter
              </Line>
              <HeldBack place={place} />
            </>
          )}
        </>
      )}
    </View>
  );
}
