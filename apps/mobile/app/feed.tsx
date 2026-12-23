import { Screen } from "@/components/ui/screen";
import { keys, useDiscover, useFeedPages } from "@foxing/client";
import { View, FlatList, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { useColors } from "@/constants/colors";
import { usePull } from "@/components/ui/pull-scroll";
import { FeedRow } from "@/components/feed/feed-row";
import {
  FeedHeader,
  FeedListEmpty,
  FeedListFooter,
  PopularSection,
} from "@/components/feed/feed-sections";

export default function FeedScreen() {
  const colors = useColors();
  const router = useRouter();
  const feed = useFeedPages();
  const pull = usePull([keys.feed, keys.notifications]);
  const trending = useDiscover().data?.trending.slice(0, 8) ?? [];
  const rows = feed.data?.pages.flatMap((p) => p.rows) ?? [];

  if (feed.isPending) {
    return (
      <Screen>
        <FeedHeader />
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={colors.brandUi} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <FeedHeader />
      <FlatList
        ListHeaderComponent={
          <PopularSection
            showFindReaders={rows.length > 0 && rows.length < 5}
            onFindReaders={() => router.push("/discover-readers")}
            trending={trending}
            onPressBook={(slug) => router.push(`/book/${slug}`)}
            sectionLabel={rows.length > 0 ? "From people you follow" : null}
          />
        }
        data={rows}
        keyExtractor={(row) => `${row.kind}:${row.id}`}
        renderItem={({ item }) => (
          <FeedRow
            row={item}
            onOpenActor={(username) => router.push(`/u/${username}`)}
            onOpenBook={(slug) => router.push(`/book/${slug}`)}
          />
        )}
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 64 }}
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        refreshControl={pull}
        onEndReached={() => {
          if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
        }}
        onEndReachedThreshold={0.4}
        ListEmptyComponent={
          <FeedListEmpty feed={feed} onFindReaders={() => router.push("/discover-readers")} />
        }
        ListFooterComponent={
          <FeedListFooter
            loadingMore={feed.isFetchingNextPage}
            hasMore={!!feed.hasNextPage}
            count={rows.length}
          />
        }
      />
    </Screen>
  );
}
