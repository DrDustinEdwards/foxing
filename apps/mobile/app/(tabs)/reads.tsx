import { inputStyle } from "@/components/ui/form-field";
import { inviteCodeFrom } from "@/lib/web-url";
import { Screen } from "@/components/ui/screen";
import { keys, readLine, useReads, useReadsIndex } from "@foxing/client";
import { useQueryClient } from "@tanstack/react-query";
import type * as W from "@foxing/types";
import { useState } from "react";
import {
  View,
  Text,
  Pressable,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  TextInput,
} from "react-native";
import { useRouter } from "expo-router";
import { UsersThree, Plus } from "phosphor-react-native";
import { CoverBox } from "@/components/book/cover-box";
import { Button } from "@/components/ui/button";
import { useSeatLink } from "@/lib/store";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { ErrorState } from "@/components/ui/error-state";
import { CreateClubSheet } from "@/components/reads/create-club-sheet";
import { EmptyState } from "@/components/ui/empty-state";

type Tab = "mine" | "discover";

const TABS: { key: Tab; label: string }[] = [
  { key: "mine", label: "My reads" },
  { key: "discover", label: "Find a read" },
];

export default function ReadsScreen() {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const index = useReadsIndex();
  // Where a seat's price may not be shown, reads that have one are left out of the list.
  const seatLink = useSeatLink();
  const found = useReads({ freeOnly: !seatLink });
  const [tab, setTab] = useState<Tab>("mine");
  const [createOpen, setCreateOpen] = useState(false);
  const [invite, setInvite] = useState("");
  const shown = tab === "mine" ? index : found;
  const loading = shown.isPending;
  const mine = index.data?.mine ?? [];
  const mineIds = new Set(mine.map((r) => r.id));
  const rows: W.ReadCard[] =
    tab === "mine"
      ? mine
      : (found.data?.pages.flatMap((p) => p.reads).filter((r) => !mineIds.has(r.id)) ?? []);

  return (
    <Screen>
      <View className="flex-row items-center justify-between px-4 pt-2 pb-3">
        <Text
          style={{
            fontFamily: Fonts.displayBold,
            fontSize: 22,
            color: colors.textPrimary,
          }}
        >
          Reads
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => setCreateOpen(true)}
          accessibilityLabel="Start a read"
          className="flex-row items-center gap-1 px-3 py-2 rounded-full"
          style={{ backgroundColor: colors.brandUi }}
        >
          <Plus color={colors.textOnBrand} size={14} weight="bold" />
          <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.textOnBrand }}>
            New
          </Text>
        </Pressable>
      </View>

      <UnderlineTabs className="flex-row px-4 mb-3" tabs={TABS} active={tab} onChange={setTab} />

      <TextInput
        value={invite}
        onChangeText={setInvite}
        onSubmitEditing={() => {
          const code = inviteCodeFrom(invite);
          if (!code) return;
          setInvite("");
          router.push(`/join/${code}` as never);
        }}
        placeholder="Have an invite? Paste the code or link"
        placeholderTextColor={colors.textTertiary}
        accessibilityLabel="Invite code or link"
        autoCapitalize="characters"
        autoCorrect={false}
        returnKeyType="join"
        style={[inputStyle(colors), { marginHorizontal: 12, marginBottom: 12 }]}
      />

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={colors.brandUi} />
        </View>
      ) : shown.isError && !shown.data ? (
        <ErrorState onRetry={() => void shown.refetch()} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(c) => c.id}
          renderItem={({ item }) => (
            <ReadCard
              read={item}
              price={seatLink}
              onPress={() => router.push(`/reads/${item.id}` as never)}
            />
          )}
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 64, gap: 8 }}
          refreshControl={
            <RefreshControl
              refreshing={shown.isRefetching && !found.isFetchingNextPage}
              onRefresh={() => void shown.refetch()}
              tintColor={colors.brandUi}
              colors={[colors.brandUi]}
            />
          }
          ListEmptyComponent={<ReadsEmpty tab={tab} onCreate={() => setCreateOpen(true)} />}
          onEndReached={() => {
            if (tab === "discover" && found.hasNextPage && !found.isFetchingNextPage)
              void found.fetchNextPage();
          }}
        />
      )}

      <CreateClubSheet
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(clubId) => {
          setCreateOpen(false);
          setTab("mine");
          void queryClient.invalidateQueries({ queryKey: keys.reads });
          router.push(`/reads/${clubId}` as never);
        }}
      />
    </Screen>
  );
}

function ReadCard({
  read,
  price,
  onPress,
}: {
  read: W.ReadCard;
  price: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="flex-row p-3 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
    >
      <CoverBox uri={read.book?.coverUrl ?? read.coverUrl} width={56} height={80} />
      <View style={{ flex: 1, marginLeft: 12, justifyContent: "center" }}>
        <Text
          style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: colors.textPrimary }}
          numberOfLines={2}
        >
          {read.title}
        </Text>
        {read.book ? (
          <Text
            style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textTertiary, marginTop: 4 }}
            numberOfLines={1}
          >
            {read.book.title}
          </Text>
        ) : null}
        <Text
          style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textTertiary, marginTop: 6 }}
        >
          {readLine(read, price)}
        </Text>
      </View>
    </Pressable>
  );
}

function ReadsEmpty({ tab, onCreate }: { tab: Tab; onCreate: () => void }) {
  const colors = useColors();
  return (
    <EmptyState
      icon={<UsersThree color={colors.brandSubtleText} size={32} weight="regular" />}
      title={tab === "mine" ? "You are not in a read yet" : "No reads to join right now"}
    >
      {tab === "mine" ? <Button label="Start a read" onPress={onCreate} /> : null}
    </EmptyState>
  );
}
