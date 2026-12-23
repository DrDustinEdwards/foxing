import { keys, useReadLive } from "@foxing/client";
import { useBookForum, useForumChapter } from "@foxing/client/book-clubs";
import type * as W from "@foxing/types";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { CaretRight } from "phosphor-react-native";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { ReadFrame } from "@/components/reads/read-frame";
import { ThreadsSection } from "@/components/reads/threads-section";
import { BackHeader } from "@/components/ui/back-header";
import { Button } from "@/components/ui/button";
import { Line } from "@/components/reads/lead-ui";
import { ErrorScreen } from "@/components/ui/error-state";
import { Screen } from "@/components/ui/screen";
import { SectionLabel } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { chapterLine, forumChapterPath, isChapterClosed } from "@/lib/forum-words";

const ROW =
  "flex-row items-center p-3 mb-2 rounded-xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark";

/** A book's talk page: open to every reader, with a chapter's talk closed until the reader has got that far. `?chapter=` opens a chapter's thread. */
export default function BookTalkScreen() {
  const { id, chapter } = useLocalSearchParams<{ id: string; chapter?: string }>();
  return chapter ? <ChapterDoor bookId={id} chapterId={chapter} /> : <Talk bookId={id} />;
}

/** Finds a chapter's thread and hands over to the thread's own screen, or says the chapter is not open yet. */
function ChapterDoor({ bookId, chapterId }: { bookId: string; chapterId: string }) {
  const colors = useColors();
  const router = useRouter();
  const chapter = useForumChapter(bookId, chapterId);

  if (chapter.data && !isChapterClosed(chapter.error))
    return <Redirect href={`/reads/thread/${chapter.data.thread.id}` as never} />;
  if (isChapterClosed(chapter.error)) {
    return (
      <Screen>
        <BackHeader title="" />
        <View className="flex-1 items-center justify-center px-8">
          <Text
            accessibilityRole="alert"
            style={{
              fontFamily: Fonts.body,
              fontSize: 14,
              color: colors.textSecondary,
              textAlign: "center",
            }}
          >
            This chapter's talk is not open yet. It opens when you have read that far.
          </Text>
          <View className="flex-row mt-4">
            <Button
              label="Go to the book"
              onPress={() => router.replace(`/book/${bookId}` as never)}
            />
          </View>
        </View>
      </Screen>
    );
  }
  if (chapter.isPending) {
    return (
      <Screen className="items-center justify-center">
        <ActivityIndicator color={colors.brandUi} />
      </Screen>
    );
  }
  return <ErrorScreen query={chapter} notFound="We couldn't find that chapter." />;
}

function Talk({ bookId }: { bookId: string }) {
  const forum = useBookForum(bookId);
  useReadLive(forum.data?.forum.id ?? null);
  return (
    <ReadFrame
      query={forum}
      notFound="This book has no talk page."
      title={(page) => `Talk about ${page.forum.title}`}
      refresh={[keys.bookForum(bookId)]}
      keyboard
    >
      {(page) => <TalkPage bookId={bookId} page={page} />}
    </ReadFrame>
  );
}

function TalkPage({ bookId, page }: { bookId: string; page: W.BookForumPage }) {
  const router = useRouter();
  return (
    <View style={{ marginTop: 4 }}>
      <Line>
        Open to every reader. A chapter's talk opens when you have read that far, so nothing here
        gets ahead of you.
      </Line>

      <ThreadsSection readId={page.forum.id} threads={page.threads} canWrite={page.canWrite} />

      {page.chapters.length > 0 ? (
        <SectionLabel style={{ marginTop: 20, marginBottom: 10 }}>Chapter by chapter</SectionLabel>
      ) : null}
      {page.chapters.map((c) => (
        <ChapterRow
          key={c.chapterId}
          chapter={c}
          onOpen={() => router.push(forumChapterPath(bookId, c.chapterId) as never)}
        />
      ))}
    </View>
  );
}

/** A chapter of the book: an open one leads to its thread, a closed one is dim and leads nowhere. */
function ChapterRow({ chapter: c, onOpen }: { chapter: W.ForumChapter; onOpen: () => void }) {
  const colors = useColors();
  const line = chapterLine(c);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${c.title}. ${line}`}
      accessibilityState={{ disabled: !c.open }}
      disabled={!c.open}
      onPress={onOpen}
      className={ROW}
      style={{ opacity: c.open ? 1 : 0.5 }}
    >
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text
          numberOfLines={2}
          style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: colors.textPrimary }}
        >
          {c.title}
        </Text>
        <Text
          style={{ fontFamily: Fonts.mono, fontSize: 11, color: colors.textTertiary, marginTop: 4 }}
        >
          {line}
        </Text>
      </View>
      {c.open ? <CaretRight color={colors.textTertiary} size={14} /> : null}
    </Pressable>
  );
}
