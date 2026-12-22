import { useReadLive, useThreadPage } from "@foxing/client";
import { useRef } from "react";
import { ActivityIndicator, ScrollView, type ScrollViewInstance, Text, View } from "react-native";
import { Screen } from "@/components/ui/screen";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { ErrorScreen } from "@/components/ui/error-state";
import { usePosts } from "@/components/reads/posts";
import { ReportButton } from "@/components/safety/report-button";
import { BackHeader } from "@/components/ui/back-header";

export default function ThreadScreen() {
  const colors = useColors();
  const router = useRouter();
  const { threadId } = useLocalSearchParams<{ threadId: string }>();
  const threadPage = useThreadPage(threadId ?? "");
  const page = threadPage.data;
  useReadLive(page?.read.id ?? null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Blocking the thread's writer hides the thread, so leave it.
  const leave = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)"));
  const posts = usePosts(page, {
    onSent: () => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 300),
    onBlocked: leave,
  });

  if (threadPage.isPending) {
    return (
      <Screen className="items-center justify-center">
        <ActivityIndicator color={colors.brandUi} />
      </Screen>
    );
  }
  if (!page) return <ErrorScreen query={threadPage} notFound="Thread not found." />;

  const thread = page.thread;

  return (
    <Screen>
      <BackHeader>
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
            {page.read.title}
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
        {posts.list}
      </ScrollView>

      {posts.composer}
    </Screen>
  );
}
