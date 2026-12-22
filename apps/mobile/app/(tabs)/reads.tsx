import { inputStyle } from "@/components/ui/form-field";
import { inviteCodeFrom } from "@/lib/web-url";
import { Screen } from "@/components/ui/screen";
import { useReads, useReadsIndex } from "@foxing/client";
import { useBookClubsIndex } from "@foxing/client/book-clubs";
import { useState } from "react";
import {
  View,
  Text,
  Pressable,
  SectionList,
  ActivityIndicator,
  Alert,
  RefreshControl,
  TextInput,
} from "react-native";
import { useRouter } from "expo-router";
import { Plus } from "phosphor-react-native";
import { ClubSheet } from "@/components/clubs/club-sheet";
import { Line } from "@/components/reads/lead-ui";
import { ListCard } from "@/components/reads/list-card";
import { Button } from "@/components/ui/button";
import { SectionLabel } from "@/components/ui/section-label";
import { clubPath, clubRow, type ListRow, readRow } from "@/lib/club-words";
import { useSeatLink } from "@/lib/store";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { ErrorState } from "@/components/ui/error-state";
import { StartReadSheet } from "@/components/reads/start-read-sheet";

type Tab = "clubs" | "reads";
type Making = "club" | "read" | null;

const TABS: { key: Tab; label: string }[] = [
  { key: "clubs", label: "Book clubs" },
  { key: "reads", label: "Led reads" },
];

/** What each tab says: its two lists' headings, and the words for a list with nothing in it. */
const WORDS = {
  clubs: {
    mine: "My book clubs",
    join: "Clubs to join",
    none: "You are not in a book club yet",
    noneToJoin: "No clubs to join right now",
    start: "Start a book club",
    making: "club",
  },
  reads: {
    mine: "My reads",
    join: "Reads to join",
    none: "You are not in a read yet",
    noneToJoin: "No reads to join right now",
    start: "Start a read",
    making: "read",
  },
} as const;

export default function ReadsScreen() {
  const colors = useColors();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("clubs");
  const [making, setMaking] = useState<Making>(null);
  const [invite, setInvite] = useState("");
  const clubs = useBookClubsIndex();
  const index = useReadsIndex();
  // Where a seat's price may not be shown, reads that have one are left out of the list.
  const seatLink = useSeatLink();
  const found = useReads({ freeOnly: !seatLink });
  const words = WORDS[tab];
  // The led reads are two answers; the one that failed, or is still coming, is the one the screen waits on.
  const reads = index.isPending || (index.isError && !index.data) ? index : found;
  const shown = tab === "clubs" ? clubs : reads;

  const mineReads = index.data?.mine ?? [];
  const mineIds = new Set(mineReads.map((r) => r.id));
  const [mine, toJoin]: ListRow[][] =
    tab === "clubs"
      ? [(clubs.data?.mine ?? []).map(clubRow), (clubs.data?.discover ?? []).map(clubRow)]
      : [
          mineReads.map((r) => readRow(r, seatLink)),
          (found.data?.pages ?? [])
            .flatMap((p) => p.reads)
            .filter((r) => !mineIds.has(r.id))
            .map((r) => readRow(r, seatLink)),
        ];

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
          Clubs
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            Alert.alert("New", undefined, [
              { text: WORDS.clubs.start, onPress: () => setMaking("club") },
              { text: WORDS.reads.start, onPress: () => setMaking("read") },
              { text: "Cancel", style: "cancel" },
            ])
          }
          accessibilityLabel="Start a book club or a read"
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

      {shown.isPending ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={colors.brandUi} />
        </View>
      ) : shown.isError && !shown.data ? (
        <ErrorState onRetry={() => void shown.refetch()} />
      ) : (
        <SectionList
          sections={[
            { title: words.mine, none: words.none, start: true, data: mine },
            { title: words.join, none: words.noneToJoin, start: false, data: toJoin },
          ]}
          keyExtractor={(row) => row.id}
          renderItem={({ item }) => <ListCard row={item} />}
          renderSectionHeader={({ section }) => (
            <SectionLabel style={{ marginTop: 8, marginBottom: 10 }}>{section.title}</SectionLabel>
          )}
          renderSectionFooter={({ section }) =>
            section.data.length > 0 ? null : (
              <View style={{ gap: 10, marginBottom: 16 }}>
                <Line size={14}>{section.none}</Line>
                {section.start ? (
                  <Button label={words.start} onPress={() => setMaking(words.making)} />
                ) : null}
              </View>
            )
          }
          stickySectionHeadersEnabled={false}
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 64 }}
          refreshControl={
            <RefreshControl
              refreshing={shown.isRefetching && !found.isFetchingNextPage}
              onRefresh={() => {
                void shown.refetch();
                if (tab === "reads") void index.refetch();
              }}
              tintColor={colors.brandUi}
              colors={[colors.brandUi]}
            />
          }
          onEndReached={() => {
            if (tab === "reads" && found.hasNextPage && !found.isFetchingNextPage)
              void found.fetchNextPage();
          }}
        />
      )}

      <ClubSheet
        visible={making === "club"}
        onClose={() => setMaking(null)}
        onSaved={(club) => {
          setMaking(null);
          setTab("clubs");
          router.push(clubPath(club.id) as never);
        }}
      />
      <StartReadSheet
        visible={making === "read"}
        onClose={() => setMaking(null)}
        onStarted={(readId) => {
          setMaking(null);
          setTab("reads");
          router.push(`/reads/${readId}/lead` as never);
        }}
      />
    </Screen>
  );
}
