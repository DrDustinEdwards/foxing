// The top of a read for its seats: the next meeting, and how far along each reader is.
import { CARD } from "@/components/ui/card";
import { useBookChapters, useRsvp } from "@foxing/client";
import { useMembers } from "@foxing/client/book-clubs";
import { aheadWords, splitMeetings, whereEveryone } from "@foxing/client/talk-words";
import type * as W from "@foxing/types";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { ChapterBars } from "@/components/book/chapter-bars";
import { MeetingCard } from "@/components/reads/meeting-card";
import { Button } from "@/components/ui/button";
import { Problem, useNow } from "@/components/ui/form-parts";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** "Sunday, 7:00 PM" for the week ahead, where the day says which; "December 27, 7:00 PM" past it. */
const when = (at: number, now: number) =>
  new Date(at).toLocaleString(undefined, {
    ...(at - now < 6 * 86_400_000 ? { weekday: "long" } : { month: "long", day: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });

/** The meeting the top block shows, which the list of meetings then leaves out. */
export const nextMeeting = (meetings: W.ReadMeeting[], now: number) =>
  splitMeetings(meetings, now).upcoming.find((m) => !m.isCancelled);

/** The next meeting: when it is, the answer, and the rest of it a tap away. */
export function NextMeeting({
  readId,
  meetings,
  coverUrl,
  owner,
}: {
  readId: string;
  meetings: W.ReadMeeting[];
  coverUrl: string | null;
  /** The leader, whom a price is paid to. */
  owner: boolean;
}) {
  const colors = useColors();
  const router = useRouter();
  const rsvp = useRsvp();
  const now = useNow();
  const [open, setOpen] = useState(false);
  const m = nextMeeting(meetings, now);
  if (!m) return null;
  // A meeting with money on it is answered on its own page, where the price is said.
  const answer = !m.money && !m.myRsvp;
  return (
    <View className="mt-4" style={{ gap: 8 }}>
      <View
        className="flex-row rounded-lg overflow-hidden"
        style={{ backgroundColor: colors.blockDark }}
      >
        {coverUrl ? <CoverBox uri={coverUrl} width={110} radius={0} /> : null}
        <View style={{ flex: 1, padding: 16, gap: 8 }}>
          <Title size={24} color={colors.textOnDark}>
            {when(m.meetingDate, now)}
          </Title>
          <Text style={{ fontFamily: Fonts.ui, fontSize: 16, color: colors.textOnDark }}>
            {m.title}
            {m.discusses ? `, up to ${m.discusses.to}` : ""}
          </Text>
          {m.myRsvp === "going" ? (
            <Text style={{ fontFamily: Fonts.strong, fontSize: 16, color: colors.textOnDark }}>
              You are going.
            </Text>
          ) : null}
          <View className="flex-row flex-wrap" style={{ gap: 8 }}>
            {open ? null : answer ? (
              <Button
                label="I will be there"
                disabled={rsvp.pending}
                onPress={() => rsvp.fire({ meetingId: m.id, status: "going" })}
              />
            ) : (
              <Button
                onDark
                label="See the meeting"
                onPress={() => router.push(`/meetings/${m.id}`)}
              />
            )}
            <Button
              onDark
              label={open ? "Hide details" : "Details"}
              expanded={open}
              onPress={() => setOpen(!open)}
            />
          </View>
        </View>
      </View>
      {/* Under the block: the words of a problem are not made to be read on the dark. */}
      <Problem error={rsvp.error} />
      {open ? (
        <MeetingCard key={m.id} readId={readId} m={m} past={false} owner={owner} named />
      ) : null}
    </View>
  );
}

/** The read's chapters as bars, with each reader who shares their place standing on the chapter they are in. */
export function WhereEveryoneIs({
  readId,
  bookId,
  chapters,
}: {
  readId: string;
  bookId: string;
  chapters: W.ReadPageChapter[];
}) {
  const colors = useColors();
  const list = useBookChapters(bookId).data?.chapters;
  const { people } = useMembers(readId);
  if (chapters.length === 0) return null;
  const bars = chapters.map((c) => ({
    id: c.chapterId,
    minutes: list?.find((x) => x.id === c.chapterId)?.minutes ?? null,
  }));
  const read = new Set(chapters.filter((c) => c.finishedAt).map((c) => c.chapterId));
  const ahead = aheadWords(chapters);
  const { at, own, said } = whereEveryone(people, chapters);
  return (
    <View style={{ marginTop: 24, gap: 10 }}>
      <Title size={24}>Where everyone is</Title>
      <View className={`${CARD} p-4`} style={{ gap: 12 }}>
        <ChapterBars chapters={bars} read={read} people={at} label={said} />
        <Text style={{ fontFamily: Fonts.strong, fontSize: 17, color: colors.textPrimary }}>
          {own}
        </Text>
        {ahead ? (
          <Text
            className="rounded-lg p-4"
            style={{
              fontFamily: Fonts.strong,
              fontSize: 16,
              color: colors.textPrimary,
              backgroundColor: colors.bgSunken,
            }}
          >
            {ahead}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
