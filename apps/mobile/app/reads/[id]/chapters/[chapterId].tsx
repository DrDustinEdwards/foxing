import {
  keys,
  useChapterNotes,
  useChapterPage,
  useFinishChapter,
  useReadLive,
  useReadPage,
  useRevealChapter,
} from "@foxing/client";
import type * as W from "@foxing/types";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { readerPath } from "@/lib/chapter-start";
import { type ScrollViewInstance, Text, View } from "react-native";
import { DiscussionStarterSheet } from "@/components/reads/discussion-starter-sheet";
import { NoteList, type NotePlace } from "@/components/reads/note-list";
import { usePosts } from "@/components/reads/posts";
import { Button } from "@/components/ui/button";
import { ReadFrame } from "@/components/reads/read-frame";
import { SectionLabel } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { authClient } from "@/lib/api";

const opens = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** A chapter of a read: the leader's intro and notes, the way into the text, and the group's notes and talk once it is read. */
export default function ChapterScreen() {
  const colors = useColors();
  const router = useRouter();
  const { id, chapterId } = useLocalSearchParams<{ id: string; chapterId: string }>();
  const chapterPage = useChapterPage(id ?? "", chapterId ?? "");
  const readPage = useReadPage(id ?? "").data;
  const viewerId = authClient.useSession().data?.user.id ?? null;
  useReadLive(chapterPage.data?.read.id ?? null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [drafting, setDrafting] = useState(false);
  const leads = readPage?.view === "seat" && readPage.leading !== null;
  const posts = usePosts(chapterPage.data?.thread, {
    leads,
    onSent: () => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 300),
  });

  const small = { fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary };
  const heading = { marginTop: 24, marginBottom: 10 };

  return (
    <ReadFrame
      query={chapterPage}
      notFound="We couldn't find that chapter."
      title={(page) => page.read.title}
      refresh={[keys.readChapters]}
      scrollRef={scrollRef}
      footer={posts.composer}
    >
      {(page) => {
        const { read, chapter } = page;
        const all = readPage?.view === "seat" ? readPage.chapters : [];
        const later = all.slice(all.findIndex((c) => c.chapterId === chapter.chapterId) + 1);
        const to = (other: string) =>
          router.replace(`/reads/${read.id}/chapters/${other}` as never);
        const place: NotePlace = {
          readId: read.id,
          bookId: read.book.id,
          chapterId: chapter.chapterId,
          viewerId,
          canReply: chapter.gate.group && chapter.gate.write,
          leads,
        };
        // Shared notes are in the lists below; here are the ones only this reader sees.
        const own = page.mine.filter((n) => n.visibility === "private" && n.type !== "bookmark");
        return (
          <>
            <Text
              accessibilityRole="header"
              style={{ fontFamily: Fonts.displayBold, fontSize: 22, color: colors.textPrimary }}
            >
              {chapter.title}
            </Text>
            <Text style={[small, { marginTop: 4 }]}>
              {chapter.finishedAt
                ? "You have finished this chapter."
                : chapter.isOpen
                  ? "Open"
                  : chapter.opensAt
                    ? `Opens ${opens(chapter.opensAt)}`
                    : "No date yet"}
            </Text>
            <View className="flex-row" style={{ gap: 8, marginTop: 12 }}>
              {page.previousChapterId ? (
                <Button label="Previous" quiet onPress={() => to(page.previousChapterId!)} />
              ) : null}
              {page.nextChapterId ? (
                <Button label="Next" quiet onPress={() => to(page.nextChapterId!)} />
              ) : null}
            </View>

            {chapter.gate.guidance ? (
              <>
                {page.intro ? (
                  <>
                    <SectionLabel style={heading}>From the leader</SectionLabel>
                    <Text
                      style={{
                        fontFamily: Fonts.body,
                        fontSize: 15,
                        lineHeight: 22,
                        color: colors.textPrimary,
                      }}
                    >
                      {page.intro}
                    </Text>
                  </>
                ) : null}
                {read.bookKind === "listing" ? null : (
                  <View style={{ marginTop: 16 }}>
                    <Button
                      label="Read the chapter"
                      onPress={() => router.push(readerPath(read.book.id, chapter, later) as never)}
                    />
                  </View>
                )}
                {page.leaderNotes && page.leaderNotes.length > 0 ? (
                  <>
                    <SectionLabel style={heading}>The leader's notes</SectionLabel>
                    <NoteList notes={page.leaderNotes} place={place} />
                  </>
                ) : null}
                <GroupTalk page={page} place={place} posts={posts.list} />
                {leads && page.thread && chapter.gate.write ? (
                  <View className="flex-row" style={{ marginTop: 8 }}>
                    <Button
                      label="Draft questions with AI"
                      quiet
                      onPress={() => setDrafting(true)}
                    />
                  </View>
                ) : null}
                {page.thread ? (
                  <DiscussionStarterSheet
                    visible={drafting}
                    readId={read.id}
                    bookId={read.book.id}
                    chapterId={chapter.chapterId}
                    threadId={page.thread.thread.id}
                    onClose={() => setDrafting(false)}
                  />
                ) : null}
                {own.length > 0 ? (
                  <>
                    <SectionLabel style={heading}>Your own notes</SectionLabel>
                    <NoteList notes={own} place={{ ...place, canReply: false }} />
                  </>
                ) : null}
              </>
            ) : (
              <Text style={[small, { marginTop: 24 }]}>This chapter has not opened yet.</Text>
            )}
          </>
        );
      }}
    </ReadFrame>
  );
}

/** The group's notes and the chapter's thread, held back until the reader has finished the chapter or asks for them. */
function GroupTalk({
  page,
  place,
  posts,
}: {
  page: W.ChapterPage;
  place: NotePlace;
  posts: React.ReactNode;
}) {
  const colors = useColors();
  const first = page.groupNotes;
  const more = useChapterNotes(place.readId, place.chapterId, first?.nextCursor ?? null);
  const finish = useFinishChapter();
  const reveal = useRevealChapter();
  const small = { fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary };
  const heading = { marginTop: 24, marginBottom: 10 };

  if (!first || !page.thread) {
    const pending = finish.pending || reveal.pending;
    const error = finish.error ?? reveal.error;
    return (
      <View style={{ marginTop: 24, gap: 10 }}>
        <Text style={{ fontFamily: Fonts.display, fontSize: 17, color: colors.textPrimary }}>
          The group's notes and talk open when you finish this chapter.
        </Text>
        <View className="flex-row flex-wrap" style={{ gap: 8 }}>
          <Button
            label="I have finished it"
            disabled={pending}
            onPress={() => finish.fire({ bookId: place.bookId, chapterId: place.chapterId })}
          />
          <Button
            label="Show me anyway"
            quiet
            disabled={pending}
            onPress={() => reveal.fire({ readId: place.readId, chapterId: place.chapterId })}
          />
        </View>
        {error ? <Text style={[small, { color: colors.error }]}>{error}</Text> : null}
      </View>
    );
  }
  const notes = [...first.notes, ...(more.data?.pages.flatMap((p) => p.notes) ?? [])];
  return (
    <>
      <SectionLabel style={heading}>The group's notes</SectionLabel>
      {notes.length === 0 ? (
        <Text style={small}>Nobody has shared a note on this chapter yet.</Text>
      ) : (
        <NoteList notes={notes} place={place} />
      )}
      {more.hasNextPage ? (
        <Button
          label="More notes"
          quiet
          disabled={more.isFetchingNextPage}
          onPress={() => void more.fetchNextPage()}
        />
      ) : null}
      <SectionLabel style={heading}>Talk about this chapter</SectionLabel>
      {posts}
    </>
  );
}
