import { Screen } from "@/components/ui/screen";
import { keys, usePeople } from "@foxing/client";
import type * as W from "@foxing/types";
import { useState } from "react";
import { ActivityIndicator, FlatList } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useColors } from "@/constants/colors";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { ErrorState } from "@/components/ui/error-state";
import { Line } from "@/components/ui/form-parts";
import { usePull } from "@/components/ui/pull-scroll";
import { BackHeader } from "@/components/ui/back-header";
import { FollowButton } from "@/components/profile/follow-button";
import { PersonRow } from "@/components/profile/person-row";
import { personName } from "@foxing/client/read-words";

type Tab = "followers" | "following";

const FOLLOW_TABS: { key: Tab; label: string }[] = [
  { key: "following", label: "Following" },
  { key: "followers", label: "Followers" },
];

export default function FollowsScreen() {
  const colors = useColors();
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === "followers" ? "followers" : "following");
  const people = usePeople();
  const shown: (W.PeoplePage["following"][number] | W.PeoplePage["followers"][number])[] =
    people.data?.[tab] ?? [];

  return (
    <Screen>
      <BackHeader title="Connections" />

      <UnderlineTabs
        className="flex-row px-4 mb-4"
        tabs={FOLLOW_TABS}
        active={tab}
        onChange={setTab}
      />

      <FlatList
        data={shown}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
        refreshControl={usePull([keys.people])}
        ListEmptyComponent={
          people.isPending ? (
            <ActivityIndicator color={colors.brandUi} style={{ marginTop: 48 }} />
          ) : people.isError ? (
            <ErrorState query={people} />
          ) : (
            <Line size={14} style={{ textAlign: "center", marginTop: 48 }}>
              {tab === "following" ? "You're not following anyone yet." : "No followers yet."}
            </Line>
          )
        }
        renderItem={({ item: p }) => (
          <PersonRow
            person={p}
            onPress={() => router.push(`/u/${p.username}`)}
            action={
              <FollowButton
                userId={p.id}
                name={personName(p)}
                isFollowing={"isFollowing" in p ? p.isFollowing : true}
                size="sm"
              />
            }
          />
        )}
      />
    </Screen>
  );
}
