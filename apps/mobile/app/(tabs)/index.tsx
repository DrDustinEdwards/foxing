import {
  keys,
  useDiscover,
  useFeed,
  useGoals,
  useLibrary,
  useMe,
  useRecommendations,
  useStreak,
  useToday,
} from "@foxing/client";
import { fromLeader } from "@foxing/client/read-words";
import { useQueryClient } from "@tanstack/react-query";
import type * as W from "@foxing/types";
import { useFocusEffect, useRouter } from "expo-router";
import { BookOpen } from "phosphor-react-native";
import { useCallback, useState } from "react";
import { ActivityIndicator, Linking, Pressable, Text, View } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { SectionRow } from "@/components/discover/discover-sections";
import { FeedRow } from "@/components/feed/feed-row";
import { SectionBlock } from "@/components/ui/section-label";
import { recordLine } from "@/lib/record-line";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { NotificationBell } from "@/components/ui/notification-bell";
import { PullScroll } from "@/components/ui/pull-scroll";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { readerPath } from "@/lib/chapter-start";

const CARD =
  "flex-row mx-4 mb-3 p-3 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark";

function timeOfDay(hour: number): string {
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

/** On the phone's own clock: "Wednesday at 6:00 AM". */
const formatOpens = (at: Date) =>
  `${at.toLocaleDateString(undefined, { weekday: "long" })} at ${at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;

export default function Today() {
  const colors = useColors();
  const router = useRouter();
  const today = useToday();
  const library = useLibrary();
  const profile = useMe().data?.profile;
  const queryClient = useQueryClient();
  // The tab stays mounted, so a seat taken or a chapter finished elsewhere shows when the reader comes back to it.
  useFocusEffect(
    useCallback(
      () => void queryClient.invalidateQueries({ queryKey: keys.today, refetchType: "active" }),
      [queryClient],
    ),
  );
  const [now] = useState(() => new Date());
  const hour = now.getHours();
  const year = now.getFullYear();
  const streak = useStreak();
  const goals = useGoals();
  const recs = useRecommendations();
  const discover = useDiscover();
  const feed = useFeed(null);

  const reads = today.data?.reads ?? [];
  const waiting = today.data?.waiting ?? [];
  // A book being read inside a read shows in that read's card, so only one read alone shows here.
  const inReads = new Set(reads.map((r) => r.read.book.id));
  const reading =
    library.data?.find((e) => e.status === "reading" && !inReads.has(e.bookId)) ?? null;
  const firstName = (profile?.displayName ?? profile?.username ?? "").split(/\s+/)[0];

  const openBook = (slug: string) => router.push(`/book/${slug}` as never);
  const recommended = recs.data?.recommendations ?? [];
  const suggested = recommended.length > 0 ? recommended : (discover.data?.trending ?? []);
  // The feed also carries "started following you" rows, which are not from people the reader follows.
  const friends = feed.data?.rows.filter((r) => r.kind !== "follower").slice(0, 3) ?? [];
  const record = recordLine(streak.data, goals.data, year);
  // The reader's groups: under the book they read alone, or first when there is none.
  const groups = (
    <>
      {waiting.map((w) => (
        <Pressable
          key={w.id}
          onPress={() => void Linking.openURL(`https://foxing.app/reads/${w.slug ?? w.id}`)}
          accessibilityRole="link"
          className={CARD}
        >
          <Text style={{ fontFamily: Fonts.ui, fontSize: 14, color: colors.textPrimary }}>
            {w.seat.status === "invited"
              ? `You are invited to ${w.title}.`
              : `Your seat in ${w.title} is held until you pay.`}
          </Text>
        </Pressable>
      ))}

      {reads.map((t) => (
        <ReadCard key={t.read.id} today={t} />
      ))}
    </>
  );

  return (
    <Screen>
      <PullScroll
        refresh={[
          keys.today,
          keys.library,
          keys.notifications,
          keys.feed,
          keys.recommendations,
          keys.discover,
          keys.goals,
          keys.streak,
        ]}
      >
        <View className="flex-row items-center justify-between px-4 pt-2 pb-4">
          <Text
            accessibilityRole="header"
            style={{
              flex: 1,
              fontFamily: Fonts.displayBold,
              fontSize: 22,
              color: colors.textPrimary,
            }}
          >
            Good {timeOfDay(hour)}
            {firstName ? `, ${firstName}` : ""}.
          </Text>
          <NotificationBell />
        </View>

        {today.isPending ? <ActivityIndicator color={colors.brandUi} /> : null}
        {today.isError && !today.data ? (
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 13,
              color: colors.textSecondary,
              marginHorizontal: 16,
              marginBottom: 12,
            }}
          >
            Couldn't load today. Pull down to try again.
          </Text>
        ) : null}

        {reading ? (
          <BookCard
            cover={reading.coverUrl}
            book={`${reading.title} by ${reading.author}`}
            over={reading.author}
            title={reading.title}
            ratio={reading.progressPct / 100}
            progress={`${Math.round(reading.progressPct)}% read`}
            action="Continue reading"
            onAction={() => router.push(`/reader/${reading.bookId}` as never)}
          />
        ) : (
          groups
        )}

        {today.data && library.data && reads.length === 0 && !reading ? (
          <EmptyState
            icon={<BookOpen color={colors.brandSubtleText} size={32} weight="regular" />}
            title="Pick a book to start."
          >
            <Button label="Find a book" onPress={() => router.push("/browse" as never)} />
          </EmptyState>
        ) : null}

        {record ? (
          <Text
            onPress={() => router.push("/goals" as never)}
            accessibilityRole="link"
            style={{
              fontFamily: Fonts.ui,
              fontSize: 13,
              color: colors.textSecondary,
              marginHorizontal: 16,
              paddingVertical: 8,
            }}
          >
            {record}
          </Text>
        ) : null}

        {suggested.length > 0 ? (
          <SectionRow
            title={recommended.length > 0 ? "Recommended for you" : "Popular this month"}
            books={suggested}
            onPressBook={openBook}
          />
        ) : null}

        {friends.length > 0 ? (
          <SectionBlock title="From people you follow">
            <View style={{ paddingHorizontal: 12, gap: 8 }}>
              {friends.map((row) => (
                <FeedRow
                  key={`${row.kind}:${row.id}`}
                  row={row}
                  onOpenActor={(username) => router.push(`/u/${username}` as never)}
                  onOpenBook={openBook}
                />
              ))}
              <View className="flex-row">
                <Button label="See all" quiet onPress={() => router.push("/feed" as never)} />
              </View>
            </View>
          </SectionBlock>
        ) : null}

        {reading && (waiting.length > 0 || reads.length > 0) ? (
          <SectionBlock title="Your clubs and reads">{groups}</SectionBlock>
        ) : null}
      </PullScroll>
    </Screen>
  );
}

/** One read: the chapter that is the reader's to read now, what the leader has added to it, and how far along they are. */
function ReadCard({ today: t }: { today: W.TodayRead }) {
  const router = useRouter();
  const { read, chapter } = t;
  const done = chapter !== null && chapter.finishedAt !== null;
  const lines = [
    fromLeader(t),
    t.continueWith
      ? `${t.behind} earlier ${t.behind === 1 ? "chapter" : "chapters"} to read, from ${t.continueWith.title}.`
      : null,
    t.nextOpensAt !== null
      ? `${chapter ? "The next chapter opens" : "The first chapter opens"} ${formatOpens(new Date(t.nextOpensAt))}.`
      : null,
    t.streak !== null && t.streak > 1 ? `${t.streak} chapters in a row` : null,
  ].filter((l): l is string => l !== null);
  return (
    <BookCard
      cover={read.book.coverUrl}
      book={`${read.book.title} by ${read.book.author}`}
      over={read.title}
      title={chapter ? chapter.title : read.book.title}
      lines={lines}
      ratio={t.chaptersFinished / Math.max(1, t.chapterCount)}
      progress={`${t.chaptersFinished} of ${t.chapterCount} chapters`}
      action={chapter ? (done ? "Join the talk" : "Read today's chapter") : "See the read"}
      quiet={done || !chapter}
      onAction={() =>
        router.push(
          (chapter && !done ? readerPath(read.book.id, chapter) : `/reads/${read.id}`) as never,
        )
      }
      onOpen={() => router.push(`/reads/${read.id}` as never)}
    />
  );
}

function BookCard(props: {
  cover: string | null;
  book: string;
  over: string;
  title: string;
  lines?: string[];
  ratio: number;
  progress: string;
  action: string;
  quiet?: boolean;
  onAction: () => void;
  onOpen?: () => void;
}) {
  const colors = useColors();
  const small = { fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary };
  return (
    <View className={CARD} style={{ gap: 12 }}>
      <CoverBox uri={props.cover} width={72} height={108} imageLabel={props.book} />
      <View style={{ flex: 1, gap: 6 }}>
        <Text
          style={[small, { paddingVertical: 8 }]}
          onPress={props.onOpen}
          accessibilityRole={props.onOpen ? "link" : undefined}
        >
          {props.over}
        </Text>
        <Text
          accessibilityRole="header"
          style={{ fontFamily: Fonts.display, fontSize: 18, color: colors.textPrimary }}
        >
          {props.title}
        </Text>
        {props.lines?.map((line) => (
          <Text key={line} style={small}>
            {line}
          </Text>
        ))}
        <ProgressBar ratio={props.ratio} />
        <Text style={{ ...small, fontSize: 12 }}>{props.progress}</Text>
        <View className="flex-row">
          <Button label={props.action} quiet={props.quiet} onPress={props.onAction} />
        </View>
      </View>
    </View>
  );
}
