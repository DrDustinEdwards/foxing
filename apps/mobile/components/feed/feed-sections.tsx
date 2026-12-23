import type * as W from "@foxing/types";
import { useColors } from "@/constants/colors";
import { useRouter } from "expo-router";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { Newspaper, UserPlus } from "phosphor-react-native";
import { BackHeader } from "@/components/ui/back-header";
import { NotificationBell } from "@/components/ui/notification-bell";
import { Fonts } from "@/constants/fonts";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionLabel } from "@/components/ui/section-label";
import { BookRow } from "@/components/book/book-row";
import { ErrorState } from "@/components/ui/error-state";
import { Button } from "@/components/ui/button";

export function FeedListEmpty({
  feed,
  onFindReaders,
}: {
  feed: { error: unknown; refetch: () => unknown };
  onFindReaders: () => void;
}) {
  const colors = useColors();
  if (feed.error) return <ErrorState query={feed} />;
  return (
    <EmptyState
      icon={<Newspaper color={colors.brandSubtleText} size={32} weight="regular" />}
      title="Your feed is quiet"
      body="What the readers you follow do shows here."
    >
      <Button label="Find readers" onPress={onFindReaders} />
    </EmptyState>
  );
}

export function FeedListFooter({
  loadingMore,
  hasMore,
  count,
}: {
  loadingMore: boolean;
  hasMore: boolean;
  count: number;
}) {
  const colors = useColors();
  if (loadingMore) {
    return (
      <View style={{ paddingVertical: 16, alignItems: "center" }}>
        <ActivityIndicator color={colors.brandUi} />
      </View>
    );
  }
  if (!hasMore && count > 0) {
    return (
      <View style={{ paddingVertical: 16, alignItems: "center" }}>
        <Text style={{ fontFamily: Fonts.ui, fontSize: 11, color: colors.textTertiary }}>
          You're all caught up.
        </Text>
      </View>
    );
  }
  return null;
}

export function FeedHeader() {
  const colors = useColors();
  const router = useRouter();
  return (
    <BackHeader title="Feed">
      <View className="flex-row items-center" style={{ gap: 12 }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push("/discover-readers")}
          hitSlop={6}
          accessibilityLabel="Find readers"
          className="px-3 py-1 rounded-full border"
          style={{ borderColor: colors.borderSubtle }}
        >
          <Text
            style={{
              fontFamily: Fonts.uiMedium,
              fontSize: 11,
              color: colors.textPrimary,
            }}
          >
            Find readers
          </Text>
        </Pressable>
        <NotificationBell />
      </View>
    </BackHeader>
  );
}

export function PopularSection({
  showFindReaders,
  onFindReaders,
  trending,
  onPressBook,
  sectionLabel,
}: {
  showFindReaders: boolean;
  onFindReaders: () => void;
  trending: W.BookCard[];
  onPressBook: (slug: string) => void;
  sectionLabel: string | null;
}) {
  const colors = useColors();
  return (
    <View style={{ marginBottom: 12 }}>
      {showFindReaders ? (
        <Pressable
          onPress={onFindReaders}
          accessibilityRole="button"
          accessibilityLabel="Find readers like you"
          className="flex-row items-center p-4 mb-3 rounded-2xl border"
          style={{
            backgroundColor: colors.brandSubtle,
            borderColor: colors.borderBrand,
            gap: 12,
          }}
        >
          <UserPlus color={colors.brandSubtleText} size={20} />
          <View style={{ flex: 1 }}>
            <Text
              style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.brandSubtleText }}
            >
              Find readers like you
            </Text>
          </View>
        </Pressable>
      ) : null}

      <BookRow
        title="Popular on Foxing this month"
        inset={0}
        books={trending}
        onOpen={onPressBook}
      />

      {sectionLabel ? (
        <View style={{ marginTop: 18, marginBottom: 6 }}>
          <SectionLabel style={{ marginBottom: 8 }}>{sectionLabel}</SectionLabel>
        </View>
      ) : null}
    </View>
  );
}
