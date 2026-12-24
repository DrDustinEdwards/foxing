import {
  fromFollowed,
  keys,
  useDiscover,
  useBookChapters,
  useFeed,
  useGoals,
  useLibrary,
  useRecommendations,
  useStreak,
  useToday,
} from "@foxing/client";
import { count, fromLeader, opensLine } from "@foxing/client/read-words";
import { useQueryClient } from "@tanstack/react-query";
import type * as W from "@foxing/types";
import { useFocusEffect, useRouter } from "expo-router";
import { BookOpen, CaretRight } from "phosphor-react-native";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { CoverBox } from "@/components/book/cover-box";

import { FeedRow } from "@/components/feed/feed-row";
import { CARD } from "@/components/ui/card";
import { SectionBlock } from "@/components/ui/section-label";
import { recordLine } from "@/lib/record-line";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { NotificationBell } from "@/components/ui/notification-bell";
import { PullScroll } from "@/components/ui/pull-scroll";
import { Announcement } from "@/components/ui/announcement";
import { TonightCard } from "@/components/today/tonight-card";
import { WeekCard } from "@/components/today/week-card";
import { TabHead } from "@/components/ui/tab-head";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { bodyChapters } from "@/lib/chapters";
import { readerPath } from "@/lib/chapter-start";
import { BookRow } from "@/components/book/book-row";

export default function Today() {
  const colors = useColors();
  const router = useRouter();
  const today = useToday();
  const library = useLibrary("reading");
  const wanted = useLibrary("want");
  const queryClient = useQueryClient();
  // The tab stays mounted, so a seat taken or a chapter finished elsewhere shows when the reader comes back to it.
  const [now, setNow] = useState(() => new Date());
  useFocusEffect(
    useCallback(() => {
      setNow(new Date());
      void queryClient.invalidateQueries({ queryKey: keys.today, refetchType: "active" });
    }, [queryClient]),
  );
  const streak = useStreak();
  const goals = useGoals();
  const recs = useRecommendations();
  const discover = useDiscover();
  const feed = useFeed(null);

  const reads = today.data?.reads ?? [];
  const waiting = today.data?.waiting ?? [];
  // A read with a chapter to read comes first: the earliest one not finished, then the book the reader is on alone.
  const chapterDue = (t: W.TodayRead) =>
    t.continueWith ?? (t.chapter && !t.chapter.finishedAt ? t.chapter : null);
  const due = reads.find(chapterDue);
  const target = due ? chapterDue(due) : null;
  const dueChapters = bodyChapters(useBookChapters(due?.read.book.id ?? "").data);
  const inReads = new Set(reads.map((r) => r.read.book.id));
  const alone = library.data?.pages.flatMap((p) => p.books).filter((e) => !inReads.has(e.bookId));
  // One Foxing has the text of comes first: it can go on from here.
  const reading = alone?.find((e) => e.readable) ?? alone?.[0];
  const others = reads.filter((t) => t !== due);
  const next = (wanted.data?.pages.flatMap((p) => p.books) ?? []).slice(0, 3);

  const openBook = (slug: string) => router.push(`/book/${slug}`);
  const recommended = recs.data?.recommendations ?? [];
  const suggested = recommended.length > 0 ? recommended : (discover.data?.trending ?? []);
  const friends = fromFollowed(feed.data?.rows ?? []);
  const record = recordLine(streak.data, goals.data, now);
  const when = now.getHours() >= 17 || now.getHours() < 4 ? "Tonight" : "Today";
  const dueNumber = dueChapters.findIndex((c) => c.id === target?.chapterId) + 1;
  const headline = due
    ? dueNumber > 0
      ? `${when}, chapter ${dueNumber}.`
      : `${when}, your club's chapter.`
    : reading
      ? `${when}, your book.`
      : today.isPending || library.isPending
        ? `${when}.`
        : reads.length > 0
          ? "Your clubs."
          : "Pick a book.";
  // The reader's groups: the invitations and unpaid places, then each read not already on top.
  const groups = (
    <>
      {waiting.map((w) => (
        <Pressable
          key={w.id}
          onPress={() => router.push(`/reads/${w.id}`)}
          accessibilityRole="link"
          className={`${CARD} flex-row items-center mx-3 mb-3 p-4`}
          style={{ gap: 12 }}
        >
          <Text
            style={{ flex: 1, fontFamily: Fonts.strong, fontSize: 16, color: colors.textPrimary }}
          >
            {w.seat.status === "invited"
              ? `You are invited to ${w.title}.`
              : `Your place in ${w.title} is held until you pay.`}
          </Text>
          <CaretRight color={colors.textSecondary} size={16} />
        </Pressable>
      ))}

      {others.map((t) => (
        <ReadCard key={t.read.id} today={t} />
      ))}
    </>
  );

  return (
    <Screen>
      <PullScroll
        refresh={[
          keys.today,
          keys.announcements,
          keys.library,
          keys.notifications,
          keys.feed,
          keys.recommendations,
          keys.discover,
          keys.goals,
          keys.streak,
          keys.stats,
        ]}
      >
        <TabHead headline={headline}>
          <NotificationBell />
        </TabHead>

        <View className="px-3">
          <Announcement placement="banner" />
          <Announcement placement="home" />
        </View>

        {today.isPending ? <ActivityIndicator color={colors.brandUi} /> : null}
        {today.isError && !today.data ? (
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 15,
              color: colors.textSecondary,
              marginHorizontal: 20,
              marginBottom: 12,
            }}
          >
            Couldn't load today. Pull down to try again.
          </Text>
        ) : null}

        {due && target ? (
          <TonightCard
            key={due.read.id}
            book={due.read.book}
            at={{ chapterId: target.chapterId }}
            lines={readLines(due)}
            onBook={() => router.push(`/reads/${due.read.id}`)}
            onRead={() => router.push(readerPath(due.read.book.id, target))}
          />
        ) : null}
        {reading && !due ? (
          <TonightCard
            key={reading.bookId}
            book={{ ...reading, id: reading.bookId }}
            at={{ percent: reading.progressPct }}
            action={reading.readable ? undefined : "See the book"}
            onBook={() => openBook(reading.slug)}
            onRead={(chapterId) =>
              reading.readable
                ? router.push(
                    // The reader keeps the saved place when it is already inside this chapter.
                    chapterId
                      ? `/reader/${reading.bookId}?chapter=${encodeURIComponent(chapterId)}`
                      : `/reader/${reading.bookId}`,
                  )
                : openBook(reading.slug)
            }
          />
        ) : null}

        {reading && due ? (
          <View style={{ marginTop: 12 }}>
            <BookCard
              cover={reading.coverUrl}
              book={[reading.title, reading.author].filter(Boolean).join(" by ")}
              over="Also reading"
              title={reading.title}
              ratio={reading.progressPct / 100}
              progress={`${Math.round(reading.progressPct)}% read`}
              action={reading.readable ? "Continue reading" : "See the book"}
              quiet
              onAction={() =>
                reading.readable ? router.push(`/reader/${reading.bookId}`) : openBook(reading.slug)
              }
              onOpen={() => openBook(reading.slug)}
            />
          </View>
        ) : null}

        {today.data && library.data && reads.length === 0 && !reading ? (
          <EmptyState
            icon={<BookOpen color={colors.textPrimary} size={32} weight="regular" />}
            title="Pick a book to start."
          >
            <Button label="Find a book" onPress={() => router.push("/browse")} />
          </EmptyState>
        ) : null}

        {waiting.length + others.length > 0 ? (
          <SectionBlock title="Your clubs">{groups}</SectionBlock>
        ) : null}

        <WeekCard record={record} onPress={() => router.push("/goals")} />

        {next.length > 0 ? (
          <BookRow title="Next on your shelf" books={next} onOpen={openBook} />
        ) : null}

        <BookRow
          title={recommended.length > 0 ? "Recommended for you" : "Popular this month"}
          books={suggested}
          onOpen={openBook}
        />

        {friends.length > 0 ? (
          <SectionBlock title="From people you follow">
            <View style={{ paddingHorizontal: 12, gap: 8 }}>
              {friends.map((row) => (
                <FeedRow
                  key={`${row.kind}:${row.id}`}
                  row={row}
                  onOpenActor={(username) => router.push(`/u/${username}`)}
                  onOpenBook={openBook}
                />
              ))}
              <View className="flex-row">
                <Button label="See all" quiet onPress={() => router.push("/feed")} />
              </View>
            </View>
          </SectionBlock>
        ) : null}
      </PullScroll>
    </Screen>
  );
}

/** What a read's card says of today, under its book. */
function readLines(t: W.TodayRead): string[] {
  return [
    fromLeader(t),
    t.continueWith
      ? `${count(t.behind, "earlier chapter")} to read, from ${t.continueWith.title}.`
      : null,
    opensLine(t),
    t.streak !== null && t.streak > 1 ? `${count(t.streak, "chapter")} in a row` : null,
  ].filter((l): l is string => l !== null);
}

/** One read: the chapter that is the reader's to read now, what the leader has added to it, and how far along they are. */
function ReadCard({ today: t }: { today: W.TodayRead }) {
  const router = useRouter();
  const { read, chapter } = t;
  const done = chapter !== null && chapter.finishedAt !== null;
  const lines = readLines(t);
  return (
    <BookCard
      cover={read.book.coverUrl}
      book={[read.book.title, read.book.author].filter(Boolean).join(" by ")}
      over={read.title}
      title={chapter ? chapter.title : read.book.title}
      lines={lines}
      ratio={t.chaptersFinished / Math.max(1, t.chapterCount)}
      progress={`${t.chaptersFinished} of ${t.chapterCount} chapters`}
      action={chapter ? (done ? "Join the talk" : "Read today's chapter") : "See the read"}
      quiet={done || !chapter}
      onAction={() =>
        router.push(chapter && !done ? readerPath(read.book.id, chapter) : `/reads/${read.id}`)
      }
      onOpen={() => router.push(`/reads/${read.id}`)}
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
  onOpen: () => void;
}) {
  const colors = useColors();
  const small = { fontFamily: Fonts.ui, fontSize: 14, color: colors.textSecondary };
  return (
    <View className={`${CARD} flex-row mx-3 mb-3 p-3`} style={{ gap: 12 }}>
      {/* The cover goes where the title does, so a screen reader is given one link. */}
      <Pressable
        onPress={props.onOpen}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <CoverBox uri={props.cover} width={72} height={108} />
      </Pressable>
      <View style={{ flex: 1, gap: 6 }}>
        <Pressable
          onPress={props.onOpen}
          accessibilityRole="link"
          accessibilityLabel={`${props.over}. ${props.title}. ${props.book}`}
          style={{ minHeight: 44, justifyContent: "center", gap: 6 }}
        >
          <Text style={small}>{props.over}</Text>
          <Text style={{ fontFamily: Fonts.strong, fontSize: 19, color: colors.textPrimary }}>
            {props.title}
          </Text>
        </Pressable>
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
