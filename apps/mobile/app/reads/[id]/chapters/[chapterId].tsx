import { keys, useChapterNotes, useChapterPage, useReadLive, useReadPage } from "@foxing/client";
import type * as W from "@foxing/types";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { readerPath } from "@/lib/chapter-start";
import { Text, View } from "react-native";
import { DiscussionStarterSheet } from "@/components/reads/discussion-starter-sheet";
import { HeldBack } from "@/components/reads/held-back";
import { NoteList, type NotePlace } from "@/components/reads/note-list";
import { usePosts } from "@/components/reads/posts";
import { Button } from "@/components/ui/button";
import { useWriterInstead } from "@/components/writers/use-writer-instead";
import { ReadFrame } from "@/components/reads/read-frame";
import { Line, ShowMore, whenText } from "@/components/ui/form-parts";
import { useToNewest } from "@/components/ui/pull-scroll";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { authClient } from "@/lib/api";

const HEADING = { marginTop: 24, marginBottom: 10 };

/** A chapter of a read: the leader's intro and notes, the way into the text, and the group's notes and talk once it is read. */
export default function ChapterScreen() {
  const colors = useColors();
  const router = useRouter();
  const { id, chapterId } = useLocalSearchParams<{
    id: string;
    chapterId: string;
  }>();
  const chapterPage = useChapterPage(id ?? "", chapterId ?? "");
  const writer = useWriterInstead(chapterPage, id ?? "", chapterId);
  const readPage = useReadPage(id ?? "").data;
  const viewerId = authClient.useSession().data?.user.id ?? null;
  useReadLive(chapterPage.data?.read.id ?? null);
  const { scroll, toNewest } = useToNewest();
  const [drafting, setDrafting] = useState(false);
  const leads = readPage?.view === "seat" && readPage.leading !== null;
  const posts = usePosts(chapterPage.data?.thread, { leads, onSent: toNewest });

  if (writer.path) return <Redirect href={writer.path} />;

  return (
    <ReadFrame
      query={writer.query}
      notFound="We couldn't find that chapter."
      title={(page) => page.read.title}
      refresh={[keys.readChapters]}
      scroll={scroll}
      footer={posts.composer}
    >
      {(page) => {
        const { read, chapter } = page;
        const all = readPage?.view === "seat" ? readPage.chapters : [];
        const later = all.slice(all.findIndex((c) => c.chapterId === chapter.chapterId) + 1);
        const to = (other: string) => router.replace(`/reads/${read.id}/chapters/${other}`);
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
              style={{ fontFamily: Fonts.heavy, fontSize: 22, color: colors.textPrimary }}
            >
              {chapter.title}
            </Text>
            <Line style={{ marginTop: 4 }}>
              {chapter.finishedAt
                ? "You have finished this chapter."
                : chapter.isOpen
                  ? "Open"
                  : chapter.opensAt
                    ? `Opens ${whenText(chapter.opensAt)}`
                    : "No date yet"}
            </Line>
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
                    <Title size={32} style={HEADING}>
                      From the leader
                    </Title>
                    <Text
                      style={{
                        fontFamily: Fonts.ui,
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
                      onPress={() => router.push(readerPath(read.book.id, chapter, later))}
                    />
                  </View>
                )}
                {page.leaderNotes && page.leaderNotes.length > 0 ? (
                  <>
                    <Title size={32} style={HEADING}>
                      The leader's notes
                    </Title>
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
                    <Title size={32} style={HEADING}>
                      Your own notes
                    </Title>
                    <NoteList notes={own} place={{ ...place, canReply: false }} />
                  </>
                ) : null}
              </>
            ) : (
              <Line style={{ marginTop: 24 }}>This chapter has not opened yet.</Line>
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
  const first = page.groupNotes;
  const more = useChapterNotes(place.readId, place.chapterId, first?.nextCursor ?? null);

  if (!first || !page.thread) return <HeldBack place={place} />;
  const notes = [...first.notes, ...(more.data?.pages.flatMap((p) => p.notes) ?? [])];
  return (
    <>
      <Title size={32} style={HEADING}>
        The group's notes
      </Title>
      {notes.length === 0 ? (
        <Line>Nobody has shared a note on this chapter yet.</Line>
      ) : (
        <NoteList notes={notes} place={place} />
      )}
      <ShowMore list={more} label="More notes" />
      <Title size={32} style={HEADING}>
        Talk about this chapter
      </Title>
      {posts}
    </>
  );
}
