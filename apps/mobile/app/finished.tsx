import { sentence } from "@/lib/words";
// A chapter just finished: how far that is, the notes it opened, and whether to read the next one now.
import {
  keys,
  useBookChapters,
  useBookPage,
  useChapterPage,
  useLibrary,
  useReaderPage,
  useReadPage,
} from "@foxing/client";
import { count, personName } from "@foxing/client/read-words";
import { aheadWords } from "@foxing/client/talk-words";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { ChapterBars } from "@/components/book/chapter-bars";
import { useFinishBook } from "@/components/book/use-finish-book";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { usePull } from "@/components/ui/pull-scroll";
import { Screen } from "@/components/ui/screen";
import { SpoilerGate } from "@/components/ui/spoiler-gate";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { authClient } from "@/lib/api";
import { readerHref, readFor } from "@/lib/chapter-start";
import { bodyChapters, readingTime } from "@/lib/chapters";
import { useLeave } from "@/lib/use-leave";

/** What finishing opened in the reader's read: the group's notes on this chapter, and how much is still shut further on. */
function FromTheClub({ readId, chapterId }: { readId: string; chapterId: string }) {
  const colors = useColors();
  const router = useRouter();
  const viewerId = authClient.useSession().data?.user.id;
  const chapterPage = useChapterPage(readId, chapterId).data;
  const readPage = useReadPage(readId).data;
  // The reader's own notes were never shut.
  const notes = (chapterPage?.groupNotes?.notes ?? []).filter(
    (n) => !n.parentId && n.author?.id !== viewerId,
  );
  const ahead = readPage?.view === "seat" ? aheadWords(readPage.chapters) : null;
  return (
    <View className="px-4 mt-6" style={{ gap: 10 }}>
      {notes.length > 0 ? (
        <Title size={24}>
          {notes.length === 1 ? "One note just opened." : "Notes just opened."}
        </Title>
      ) : null}
      {notes.slice(0, 3).map((n) => (
        <View key={n.id} className={`${CARD} flex-row p-4`} style={{ gap: 12 }}>
          <Avatar profile={n.author} size={44} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ fontFamily: Fonts.strong, fontSize: 15, color: colors.textPrimary }}>
              {personName(n.author)}
            </Text>
            <SpoilerGate covers={n.containsSpoilers}>
              <Text
                style={{
                  fontFamily: Fonts.ui,
                  fontSize: 17,
                  lineHeight: 25,
                  color: colors.textPrimary,
                }}
              >
                {n.body ?? n.quote}
              </Text>
            </SpoilerGate>
          </View>
        </View>
      ))}
      {chapterPage ? (
        <Button
          quiet
          wide
          label="Open this chapter's notes and talk"
          onPress={() => router.push(`/reads/${readId}/chapters/${chapterId}`)}
        />
      ) : null}
      {ahead ? (
        <Text style={{ fontFamily: Fonts.ui, fontSize: 14, color: colors.textSecondary }}>
          {ahead}
        </Text>
      ) : null}
    </View>
  );
}

export default function Finished() {
  const colors = useColors();
  const router = useRouter();
  const {
    id,
    chapter: chapterId,
    read: askedRead,
  } = useLocalSearchParams<{
    id: string;
    chapter: string;
    read?: string;
  }>();
  const readerPage = useReaderPage(id ?? "");
  const book = readerPage.data?.book;
  const read = readFor(readerPage.data?.shareableClubs, askedRead);
  const list = useBookChapters(book?.id ?? "");
  // The cover comes from the shelf, which the phone keeps, or with the book's page.
  const page = useBookPage(book?.slug ?? "").data;
  const shelved = useLibrary("reading")
    .data?.pages.flatMap((p) => p.books)
    .find((b) => b.bookId === book?.id);
  const whole = book && {
    ...book,
    readable: true,
    coverUrl: page?.book.coverUrl ?? shelved?.coverUrl ?? null,
  };
  const { finish, sheet } = useFinishBook(whole, {
    next: page?.nextInSeries,
    leave: true,
  });
  const pull = usePull([keys.reads]);

  const close = useLeave();
  const body = bodyChapters(list.data);
  const index = body.findIndex((c) => c.id === chapterId);
  const chapter = body[index];

  if (!book || !chapter) {
    const failed = readerPage.isError ? readerPage : list.isError ? list : null;
    return (
      <Screen>
        {failed ? (
          <ErrorState query={failed} />
        ) : book && list.data ? (
          <Text
            className="px-4"
            style={{
              fontFamily: Fonts.ui,
              fontSize: 16,
              color: colors.textSecondary,
              marginTop: 48,
            }}
          >
            We couldn't find that chapter.
          </Text>
        ) : (
          <ActivityIndicator color={colors.brandUi} style={{ marginTop: 48 }} />
        )}
        <View className="px-4 mt-4">
          <Button quiet wide label="Close" onPress={close} />
        </View>
      </Screen>
    );
  }

  const number = index + 1;
  const next = body[index + 1];
  const finished = new Set([...(list.data?.finished ?? []), chapter.id]);
  const done = body.filter((c) => finished.has(c.id)).length;
  return (
    <Screen bare edges={["bottom"]} className="flex-1 bg-bg-base-light dark:bg-bg-base-dark">
      {/* The status bar's words sit on the fox field. */}
      <StatusBar style="light" />
      <ScrollView refreshControl={pull} contentContainerStyle={{ paddingBottom: 24 }}>
        {/* The fox field reaches behind the status bar. */}
        <Screen bare edges={["top"]} style={{ backgroundColor: colors.field }}>
          <View className="px-5 pb-6" style={{ gap: 16 }}>
            <Pressable
              onPress={close}
              hitSlop={10}
              accessibilityRole="button"
              className="self-start justify-center"
              style={{ minHeight: 44 }}
            >
              <Text
                style={{
                  fontFamily: Fonts.strong,
                  fontSize: 16,
                  color: colors.textOnField,
                }}
              >
                Close
              </Text>
            </Pressable>
            <Title size={48} color={colors.textOnField}>
              {`Chapter ${number}, done.`}
            </Title>
            <Text
              style={{
                fontFamily: Fonts.ui,
                fontSize: 18,
                lineHeight: 26,
                color: colors.textOnField,
              }}
            >
              {chapter.minutes === null ? "" : `${sentence(readingTime(chapter.minutes))}. `}
              You have finished {count(done, "chapter")} of {book.title}.
            </Text>
            <ChapterBars
              chapters={body}
              read={finished}
              onFox
              label={`${done} of ${body.length} chapters finished`}
            />
          </View>
        </Screen>

        {read ? <FromTheClub readId={read.id} chapterId={chapter.id} /> : null}

        <View className="mx-4 mt-4 rounded-lg p-5" style={{ backgroundColor: colors.blockDark }}>
          <Title size={24} color={colors.textOnDark}>
            {!next
              ? "That was the last chapter."
              : next.minutes === null
                ? `Chapter ${number + 1} is next.`
                : `Chapter ${number + 1} is ${readingTime(next.minutes)}.`}
          </Title>
          <View style={{ gap: 10, marginTop: 16 }}>
            {next ? null : (
              <Button wide label="I finished the book" onPress={() => void finish()} />
            )}
            {next ? (
              <Button
                wide
                label="Keep going"
                onPress={() =>
                  router.replace(readerHref(id!, { chapter: next.id, read: read?.id }))
                }
              />
            ) : null}
            <Button onDark wide label={next ? "That is enough for now" : "Done"} onPress={close} />
          </View>
        </View>
      </ScrollView>
      {sheet}
    </Screen>
  );
}
