import {
  usePinThread,
  useReadLive,
  useReadPage,
  useRemoveThread,
  useThreadPage,
} from "@foxing/client";
import { useBookClubPage } from "@foxing/client/book-clubs";
import type * as W from "@foxing/types";
import { useRef } from "react";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  type ScrollViewInstance,
  Text,
  View,
} from "react-native";
import { Screen } from "@/components/ui/screen";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { ErrorScreen, isNotFound } from "@/components/ui/error-state";
import { usePosts } from "@/components/reads/posts";
import { ReportButton } from "@/components/safety/report-button";
import { BackHeader } from "@/components/ui/back-header";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/api";
import { threadContext, threadHome } from "@/lib/forum-words";

export default function ThreadScreen() {
  const colors = useColors();
  const { threadId } = useLocalSearchParams<{ threadId: string }>();
  const threadPage = useThreadPage(threadId ?? "");

  if (threadPage.isPending) {
    return (
      <Screen className="items-center justify-center">
        <ActivityIndicator color={colors.brandUi} />
      </Screen>
    );
  }
  // A thread that has since closed or been taken down is not found, whatever copy is still held.
  if (!threadPage.data || isNotFound(threadPage.error))
    return <ErrorScreen query={threadPage} notFound="Thread not found." />;
  // A book's forum has no leaders and no read page to ask.
  return threadPage.data.read.bookSlug ? (
    <Thread page={threadPage.data} leads={false} />
  ) : (
    <SeatThread page={threadPage.data} />
  );
}

/** A read's or a book club's thread: the people leading it pin and take down. */
function SeatThread({ page }: { page: W.ReadThreadPage }) {
  const read = useReadPage(page.read.id);
  // A book club's page is not a read's: asked for only once the read is not found.
  const club = useBookClubPage(page.read.id, undefined, undefined, read.isError).data;
  const leads =
    read.data?.view === "seat"
      ? read.data.leading !== null
      : club?.view === "member" && club.leading !== null;
  return <Thread page={page} leads={leads} />;
}

function Thread({ page, leads }: { page: W.ReadThreadPage; leads: boolean }) {
  const colors = useColors();
  const router = useRouter();
  const { read, thread } = page;
  const at = { readId: read.id, threadId: thread.id };
  useReadLive(read.id);
  const viewerId = authClient.useSession().data?.user.id ?? null;
  const own = viewerId !== null && thread.author?.id === viewerId;
  const pin = usePinThread();
  const remove = useRemoveThread();
  const scrollRef = useRef<ScrollViewInstance>(null);
  // A thread that is gone for you (taken down, or started by someone you blocked) is left, for its read or the book's talk page.
  const leave = () =>
    router.canGoBack() ? router.back() : router.replace(threadHome(read) as never);
  const posts = usePosts(page, {
    leads,
    onSent: () => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 300),
    onBlocked: leave,
  });
  const takeDown = own ? "Delete thread" : "Take down thread";
  const failed = remove.error ?? pin.error;

  return (
    <Screen>
      <BackHeader onBack={leave}>
        <View style={{ flex: 1, marginLeft: 4 }}>
          <Text
            numberOfLines={2}
            style={{
              fontFamily: Fonts.displayBold,
              fontSize: 16,
              color: colors.textPrimary,
            }}
          >
            {thread.title}
          </Text>
          <Text
            style={{ fontFamily: Fonts.ui, fontSize: 11, color: colors.textTertiary, marginTop: 2 }}
            numberOfLines={1}
          >
            {threadContext(read)}
          </Text>
        </View>
        <ReportButton
          person={thread.author}
          targetType="club_thread"
          targetId={thread.id}
          onBlocked={leave}
        />
      </BackHeader>

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 24, paddingTop: 8 }}
      >
        <View className="flex-row flex-wrap" style={{ gap: 8, marginBottom: 12 }}>
          {leads ? (
            <Button
              label={thread.isPinned ? "Unpin" : "Pin"}
              quiet
              disabled={pin.pending}
              accessibilityLabel={thread.isPinned ? "Unpin this thread" : "Pin this thread"}
              onPress={() => pin.fire({ ...at, on: !thread.isPinned })}
            />
          ) : null}
          {/* A chapter's own thread is nobody's to take down. */}
          {!thread.chapterId && (leads || (own && !thread.ofMeeting)) ? (
            <Button
              label={takeDown}
              quiet
              disabled={remove.pending}
              onPress={() =>
                Alert.alert(`${takeDown}?`, "Its posts go with it.", [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: takeDown,
                    style: "destructive",
                    onPress: () => void remove.run(at).then((done) => done && leave()),
                  },
                ])
              }
            />
          ) : null}
        </View>
        {failed ? (
          <Text
            accessibilityRole="alert"
            style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.error, marginBottom: 12 }}
          >
            {failed}
          </Text>
        ) : null}
        {posts.list}
      </ScrollView>

      {posts.composer}
    </Screen>
  );
}
