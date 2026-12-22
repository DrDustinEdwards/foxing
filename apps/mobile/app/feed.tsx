import { Screen } from "@/components/ui/screen";
import { keys, useDiscover, useFeedPages } from "@foxing/client";
import { useQueryClient } from "@tanstack/react-query";
import { View, FlatList, ActivityIndicator, RefreshControl } from "react-native";
import { useRouter } from "expo-router";
import { useColors } from "@/constants/colors";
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
  const queryClient = useQueryClient();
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
            showFindReaders={rows.length < 5}
            onFindReaders={() => router.push("/discover-readers" as never)}
            trending={trending}
            onPressBook={(slug) => router.push(`/book/${slug}` as never)}
            sectionLabel={rows.length > 0 ? "From people you follow" : null}
          />
        }
        data={rows}
        keyExtractor={(row) => `${row.kind}:${row.id}`}
        renderItem={({ item }) => (
          <FeedRow
            row={item}
            onOpenActor={(username) => router.push(`/u/${username}` as never)}
            onOpenBook={(slug) => router.push(`/book/${slug}` as never)}
          />
        )}
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 64 }}
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        refreshControl={
          <RefreshControl
            refreshing={feed.isRefetching && !feed.isFetchingNextPage}
            onRefresh={() => {
              void feed.refetch();
              void queryClient.invalidateQueries({ queryKey: keys.notifications });
            }}
            tintColor={colors.brandUi}
            colors={[colors.brandUi]}
          />
        }
        onEndReached={() => {
          if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
        }}
        onEndReachedThreshold={0.4}
        ListEmptyComponent={
          <FeedListEmpty
            error={feed.isError ? "Check your connection and pull to try again." : null}
          />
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
