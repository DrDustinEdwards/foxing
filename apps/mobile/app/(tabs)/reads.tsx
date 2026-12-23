import { inputStyle } from "@/components/ui/form-field";
import { inviteCodeFrom } from "@/lib/web-url";
import { Screen } from "@/components/ui/screen";
import { useReads, useReadsIndex } from "@foxing/client";
import {
  useBookClubsIndex,
  useForYou,
  useFoundClubs,
  useRestoreBookClub,
} from "@foxing/client/book-clubs";
import { friendsLine } from "@foxing/client/talk-words";
import type * as W from "@foxing/types";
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
import { Finder, type Found } from "@/components/reads/finder";
import { Line, Problem } from "@/components/reads/lead-ui";
import { ListCard } from "@/components/reads/list-card";
import { Button } from "@/components/ui/button";
import { SectionLabel } from "@/components/ui/section-label";
import { clubPath, clubRow, type ListRow, readRow } from "@/lib/club-words";
import { storeSells, useJoinable, usePriceLine, useSeatLink } from "@/lib/store";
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
    shelf: "Clubs reading a book on your shelf",
    friends: "Clubs with people you follow",
    search: "Search book clubs",
    noMatch: "No club matches. Try other words or another genre.",
    start: "Start a book club",
    making: "club",
  },
  reads: {
    mine: "My reads",
    join: "Reads to join",
    none: "You are not in a read yet",
    noneToJoin: "No reads to join right now",
    shelf: "Reads of a book on your shelf",
    friends: "Reads with people you follow",
    search: "Search reads",
    noMatch: "No read matches. Try other words or another genre.",
    start: "Start a read",
    making: "read",
  },
} as const;

const withFriends = (row: ListRow, card: W.WithFriends): ListRow => ({
  ...row,
  line: `${row.line}\n${friendsLine(card)}`,
});

export default function ReadsScreen() {
  const colors = useColors();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("clubs");
  const [making, setMaking] = useState<Making>(null);
  const [invite, setInvite] = useState("");
  const [found, setFound] = useState<Found>({});
  const clubs = useBookClubsIndex();
  const clubsFound = useFoundClubs(found);
  const reads = useReadsIndex();
  // Where a seat's price may not be shown, reads that have one are left out of the lists.
  const seatLink = useSeatLink();
  const linePrice = usePriceLine();
  const readsFound = useReads({ ...found, freeOnly: !storeSells && !seatLink });
  const forYou = { clubs: useForYou("clubs").data, reads: useForYou("reads").data };
  const readsOnShelf = useJoinable(forYou.reads?.shelf ?? []);
  const readsOfFriends = useJoinable(forYou.reads?.friends ?? []);
  const restore = useRestoreBookClub();
  // A search of one list is not a search of the other.
  const openTab = (next: Tab) => {
    if (next !== tab) setFound({});
    setTab(next);
  };
  const words = WORDS[tab];
  const [shown, finding] = tab === "clubs" ? [clubs, clubsFound] : [reads, readsFound];

  const readOf = (r: W.ReadCard) => readRow(r, linePrice(r.price));
  const mine: ListRow[] =
    tab === "clubs" ? (clubs.data?.mine ?? []).map(clubRow) : (reads.data?.mine ?? []).map(readOf);
  const mineIds = new Set(mine.map((row) => row.id));
  const toJoin = (
    tab === "clubs"
      ? (clubsFound.data?.clubs ?? []).map(clubRow)
      : (readsFound.data?.pages ?? []).flatMap((p) => p.reads).map(readOf)
  ).filter((row) => !mineIds.has(row.id));
  const [onShelf, ofFriends]: ListRow[][] =
    tab === "clubs"
      ? [
          (forYou.clubs?.shelf ?? []).map(clubRow),
          (forYou.clubs?.friends ?? []).map((c) => withFriends(clubRow(c), c)),
        ]
      : [readsOnShelf.map(readOf), readsOfFriends.map((r) => withFriends(readOf(r), r))];
  const closed = tab === "clubs" ? (clubs.data?.closed ?? []) : [];
  const narrowed = !!found.q || !!found.genre;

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

      <UnderlineTabs className="flex-row px-4 mb-3" tabs={TABS} active={tab} onChange={openTab} />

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
            { key: "mine", title: words.mine, data: mine },
            // Suggestions show only when there are some.
            ...[
              { key: "shelf", title: words.shelf, data: onShelf },
              { key: "friends", title: words.friends, data: ofFriends },
            ].filter((s) => s.data.length > 0),
            { key: "join", title: words.join, data: toJoin },
          ]}
          keyExtractor={(row, i) => `${row.id} ${i}`}
          renderItem={({ item }) => <ListCard row={item} />}
          renderSectionHeader={({ section }) => (
            <View style={{ marginTop: 8, marginBottom: 10, gap: 10 }}>
              <SectionLabel>{section.title}</SectionLabel>
              {section.key === "join" ? (
                <Finder key={tab} label={words.search} found={found} onFind={setFound} />
              ) : null}
            </View>
          )}
          renderSectionFooter={({ section }) => {
            if (section.data.length > 0) return null;
            if (section.key === "mine")
              return (
                <View style={{ gap: 10, marginBottom: 16 }}>
                  <Line size={14}>{words.none}</Line>
                  <Button label={words.start} onPress={() => setMaking(words.making)} />
                </View>
              );
            return (
              <Line size={14} style={{ marginBottom: 16 }}>
                {finding.isPending
                  ? "Loading..."
                  : finding.isError
                    ? "The list did not load. Pull down to try again."
                    : narrowed
                      ? words.noMatch
                      : words.noneToJoin}
              </Line>
            );
          }}
          ListFooterComponent={
            closed.length > 0 ? (
              <View style={{ gap: 10, marginTop: 8 }}>
                <SectionLabel>Closed by you</SectionLabel>
                {closed.map((club) => (
                  <View key={club.id} style={{ gap: 6 }}>
                    <Line size={14}>
                      {club.name} · can come back until{" "}
                      {new Date(club.restoreBy).toLocaleDateString()}
                    </Line>
                    <Button
                      label="Bring it back"
                      quiet
                      accessibilityLabel={`Bring back ${club.name}`}
                      disabled={restore.pending}
                      onPress={() => restore.fire({ clubId: club.id })}
                    />
                  </View>
                ))}
                <Problem error={restore.error} />
              </View>
            ) : undefined
          }
          stickySectionHeadersEnabled={false}
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 64 }}
          refreshControl={
            <RefreshControl
              refreshing={shown.isRefetching}
              onRefresh={() => {
                void shown.refetch();
                void finding.refetch();
              }}
              tintColor={colors.brandUi}
              colors={[colors.brandUi]}
            />
          }
          onEndReached={() => {
            if (tab === "reads" && readsFound.hasNextPage && !readsFound.isFetchingNextPage)
              void readsFound.fetchNextPage();
          }}
        />
      )}

      {making === "club" ? (
        <ClubSheet
          onClose={() => setMaking(null)}
          onSaved={(club) => {
            setMaking(null);
            openTab("clubs");
            router.push(clubPath(club.id) as never);
          }}
        />
      ) : null}
      <StartReadSheet
        visible={making === "read"}
        onClose={() => setMaking(null)}
        onStarted={(readId) => {
          setMaking(null);
          openTab("reads");
          router.push(`/reads/${readId}/lead` as never);
        }}
      />
    </Screen>
  );
}
