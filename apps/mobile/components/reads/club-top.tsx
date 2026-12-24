// The top of a read for its seats: the next meeting, and how far along each reader is.
import { useBookChapters, useReadPeople, useRsvp } from "@foxing/client";
import { count } from "@foxing/client/read-words";
import { splitMeetings } from "@foxing/client/talk-words";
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
          <Title size={30} color={colors.textOnDark}>
            {when(m.meetingDate, now)}
          </Title>
          <Text style={{ fontFamily: Fonts.ui, fontSize: 16, color: colors.textOnDark }}>
            {m.title}
            {m.discusses ? `, up to ${m.discusses.to}` : ""}
          </Text>
          <View className="flex-row flex-wrap" style={{ gap: 8 }}>
            {open ? null : (
              <Button
                label={
                  answer
                    ? "I will be there"
                    : m.myRsvp === "going"
                      ? "You are going"
                      : "See the meeting"
                }
                disabled={rsvp.pending}
                onPress={() =>
                  answer
                    ? rsvp.fire({ meetingId: m.id, status: "going" })
                    : router.push(`/meetings/${m.id}`)
                }
              />
            )}
            <Button
              onDark
              label={open ? "Hide details" : "Details"}
              expanded={open}
              onPress={() => setOpen(!open)}
            />
          </View>
          <Problem error={rsvp.error} />
        </View>
      </View>
      {open ? <MeetingCard readId={readId} m={m} past={false} owner={owner} named /> : null}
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
  const people = useReadPeople(readId).data?.pages[0]?.people ?? [];
  if (chapters.length === 0) return null;
  const bars = chapters.map((c) => ({
    id: c.chapterId,
    minutes: list?.find((x) => x.id === c.chapterId)?.minutes ?? null,
  }));
  const read = chapters.filter((c) => c.finishedAt).length;
  const shut = chapters.reduce((sum, c) => sum + c.waiting, 0);
  const at = people.flatMap((p) =>
    p.progress && !p.progress.stopped
      ? [{ at: Math.min(p.progress.finished, bars.length - 1), profile: p.profile }]
      : [],
  );
  const words = `You have read ${read} of ${count(chapters.length, "chapter")}.`;
  return (
    <View style={{ marginTop: 24, gap: 10 }}>
      <Title size={32}>Where everyone is</Title>
      <View
        className="rounded-lg p-4 bg-bg-surface-light dark:bg-bg-surface-dark"
        style={{ gap: 12 }}
      >
        <ChapterBars chapters={bars} read={read} people={at} label={words} />
        <Text style={{ fontFamily: Fonts.strong, fontSize: 17, color: colors.textPrimary }}>
          {words}
        </Text>
        {shut > 0 ? (
          <Text
            className="rounded-lg p-4"
            style={{
              fontFamily: Fonts.strong,
              fontSize: 16,
              color: colors.textPrimary,
              backgroundColor: colors.bgSunken,
            }}
          >
            {shut === 1 ? "1 more note is" : `${shut} more notes are`} ahead of you. They open as
            you read.
          </Text>
        ) : null}
      </View>
    </View>
  );
}
