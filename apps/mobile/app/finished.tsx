// A chapter just finished: how far that is, the notes it opened, and whether to read the next one now.
import {
  keys,
  useBookChapters,
  useBookPage,
  useChapterPage,
  useReaderPage,
  useReadPage,
  useSetBookStatus,
} from "@foxing/client";
import { count, personName } from "@foxing/client/read-words";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, Pressable, ScrollView, Text, useColorScheme, View } from "react-native";
import { ChapterBars } from "@/components/book/chapter-bars";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { usePull } from "@/components/ui/pull-scroll";
import { Screen } from "@/components/ui/screen";
import { SpoilerGate } from "@/components/ui/spoiler-gate";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { authClient } from "@/lib/api";
import { bodyChapters, readingTime } from "@/lib/chapters";

/** What finishing opened in the reader's read: the group's notes on this chapter, and how much is still shut further on. */
function FromTheClub({ readId, chapterId }: { readId: string; chapterId: string }) {
  const colors = useColors();
  const router = useRouter();
  const viewerId = authClient.useSession().data?.user.id;
  const chapterPage = useChapterPage(readId, chapterId).data;
  const readPage = useReadPage(readId).data;
  const notes = (chapterPage?.groupNotes?.notes ?? []).filter((n) => !n.parentId);
  const shut =
    readPage?.view === "seat" ? readPage.chapters.reduce((sum, c) => sum + c.waiting, 0) : 0;
  return (
    <View className="px-4 mt-6" style={{ gap: 10 }}>
      {notes.length > 0 ? (
        <Title size={32}>
          {notes.length === 1 ? "One note just opened." : "Notes just opened."}
        </Title>
      ) : null}
      {notes.slice(0, 3).map((n) => (
        <View
          key={n.id}
          className="flex-row rounded-lg p-4 bg-bg-surface-light dark:bg-bg-surface-dark"
          style={{ gap: 12 }}
        >
          <Avatar profile={n.author} size={44} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ fontFamily: Fonts.strong, fontSize: 15, color: colors.textPrimary }}>
              {personName(n.author)}
            </Text>
            <SpoilerGate covers={n.containsSpoilers && n.author?.id !== viewerId}>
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
      {shut > 0 ? (
        <Text
          className="p-4 rounded-lg"
          style={{
            fontFamily: Fonts.ui,
            fontSize: 16,
            color: colors.textPrimary,
            backgroundColor: colors.bgSunken,
          }}
        >
          {count(shut, "more note or post", "more notes and posts")} further on. Still shut.
        </Text>
      ) : null}
    </View>
  );
}

export default function Finished() {
  const colors = useColors();
  const router = useRouter();
  const { id, chapter: chapterId } = useLocalSearchParams<{ id: string; chapter: string }>();
  const readerPage = useReaderPage(id ?? "");
  const book = readerPage.data?.book;
  const read = readerPage.data?.shareableClubs[0];
  const list = useBookChapters(book?.id ?? "");
  const setBookStatus = useSetBookStatus();
  // The cover, for the shelf and the finished screen.
  const full = useBookPage(book?.slug ?? "").data?.book;
  const scheme = useColorScheme();
  const pull = usePull([keys.reads]);

  const close = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)"));
  const body = bodyChapters(list.data);
  const index = body.findIndex((c) => c.id === chapterId);
  const chapter = body[index];

  if (!book || !chapter) {
    const failed = readerPage.isError ? readerPage : list.isError ? list : null;
    return (
      <Screen>
        {failed ? (
          <ErrorState query={failed} />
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
  return (
    <Screen bare edges={["bottom"]} className="flex-1 bg-bg-base-light dark:bg-bg-base-dark">
      {/* The status bar's words sit on the fox field. */}
      <StatusBar style={scheme === "dark" ? "dark" : "light"} />
      <ScrollView refreshControl={pull} contentContainerStyle={{ paddingBottom: 24 }}>
        {/* The fox field reaches behind the status bar. */}
        <Screen bare edges={["top"]} style={{ backgroundColor: colors.brandUi }}>
          <View className="px-5 pb-6" style={{ gap: 16 }}>
            <Pressable
              onPress={close}
              hitSlop={10}
              accessibilityRole="button"
              className="self-start justify-center"
              style={{ minHeight: 44 }}
            >
              <Text style={{ fontFamily: Fonts.strong, fontSize: 16, color: colors.textOnBrand }}>
                Close
              </Text>
            </Pressable>
            <Title size={72} color={colors.textOnBrand}>
              {`Chapter ${number}, done.`}
            </Title>
            <Text
              style={{
                fontFamily: Fonts.ui,
                fontSize: 18,
                lineHeight: 26,
                color: colors.textOnBrand,
              }}
            >
              {chapter.minutes === null
                ? ""
                : `${readingTime(chapter.minutes).replace("about", "About")}. `}
              You are {count(number, "chapter")} into {book.title}.
            </Text>
            <ChapterBars
              chapters={body}
              read={number}
              onFox
              label={`${number} of ${body.length}`}
            />
          </View>
        </Screen>

        {read ? <FromTheClub readId={read.id} chapterId={chapter.id} /> : null}

        <View className="mx-4 mt-4 rounded-lg p-5" style={{ backgroundColor: colors.blockDark }}>
          <Title size={32} color={colors.textOnDark}>
            {!next
              ? "That was the last chapter."
              : next.minutes === null
                ? `Chapter ${number + 1} is next.`
                : `Chapter ${number + 1} is ${readingTime(next.minutes)}.`}
          </Title>
          <View style={{ gap: 10, marginTop: 16 }}>
            {!next && full ? (
              <Button
                wide
                label="I finished the book"
                onPress={() => {
                  setBookStatus.fire({ bookId: book.id, status: "finished", book: full });
                  router.replace({
                    pathname: "/quote-card",
                    params: {
                      type: "finished",
                      bookId: full.id,
                      bookTitle: full.title,
                      author: full.author,
                      coverUrl: full.coverUrl ?? "",
                    },
                  });
                }}
              />
            ) : null}
            {next ? (
              <Button
                wide
                label="Keep going"
                onPress={() =>
                  router.replace(`/reader/${id}?chapter=${encodeURIComponent(next.id)}`)
                }
              />
            ) : null}
            <Pressable
              onPress={close}
              accessibilityRole="button"
              className="rounded-lg items-center justify-center"
              style={{ minHeight: 56, backgroundColor: "rgba(243,243,241,0.14)" }}
            >
              <Text style={{ fontFamily: Fonts.strong, fontSize: 16, color: colors.textOnDark }}>
                {next ? "That is enough for now" : "Done"}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
}
