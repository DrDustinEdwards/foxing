import { dayText, inputStyle, Line, Problem } from "@/components/ui/form-parts";
import { inviteCodeFrom } from "@/lib/web-url";
import { Screen } from "@/components/ui/screen";
import { keys, useReads, useReadsIndex } from "@foxing/client";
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
  TextInput,
} from "react-native";
import { useRouter } from "expo-router";
import { ClubSheet } from "@/components/clubs/club-sheet";
import { Finder, type Found } from "@/components/reads/finder";
import { ListCard } from "@/components/reads/list-card";
import { Button } from "@/components/ui/button";
import { Title } from "@/components/ui/title";
import { TabHead } from "@/components/ui/tab-head";
import { clubPath, clubRow, type ListRow, readRow } from "@/lib/club-words";
import { storeSells, useJoinable, usePriceLine, useSeatLink } from "@/lib/store";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { SegmentTabs } from "@/components/ui/segment-tabs";
import { usePull } from "@/components/ui/pull-scroll";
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
  const pull = usePull([keys.reads]);
  const code = inviteCodeFrom(invite);
  const join = () => {
    if (!code) return;
    setInvite("");
    router.push(`/join/${code}`);
  };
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
      <SectionList
        // The invite and the search are typed in here: a tap on Join is a tap, not the keyboard going away.
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ marginHorizontal: -12 }}>
            <TabHead headline="Read it together.">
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
                hitSlop={14}
              >
                <Text style={{ fontFamily: Fonts.strong, fontSize: 16, color: colors.textPrimary }}>
                  New
                </Text>
              </Pressable>
            </TabHead>

            <SegmentTabs
              className="flex-row px-4 mb-3"
              tabs={TABS}
              active={tab}
              onChange={openTab}
            />

            <View className="flex-row items-center px-3 mb-3" style={{ gap: 8 }}>
              <TextInput
                value={invite}
                onChangeText={setInvite}
                onSubmitEditing={join}
                placeholder="Have an invite? Paste the code or link"
                placeholderTextColor={colors.textSecondary}
                accessibilityLabel="Invite code or link"
                autoCapitalize="characters"
                autoCorrect={false}
                returnKeyType="join"
                style={[inputStyle(colors), { flex: 1 }]}
              />
              <Button
                label="Join"
                quiet
                accessibilityLabel="Join with this invite"
                disabled={!code}
                onPress={join}
              />
            </View>
          </View>
        }
        ListEmptyComponent={
          shown.isError ? (
            <ErrorState query={shown} />
          ) : (
            <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
          )
        }
        sections={
          !shown.data
            ? []
            : [
                { key: "mine", title: words.mine, data: mine },
                // Suggestions show only when there are some.
                ...[
                  { key: "shelf", title: words.shelf, data: onShelf },
                  { key: "friends", title: words.friends, data: ofFriends },
                ].filter((s) => s.data.length > 0),
                { key: "join", title: words.join, data: toJoin },
              ]
        }
        keyExtractor={(row, i) => `${row.id} ${i}`}
        renderItem={({ item }) => <ListCard row={item} />}
        renderSectionHeader={({ section }) => (
          <View style={{ marginTop: 8, marginBottom: 10, gap: 10 }}>
            <Title size={32}>{section.title}</Title>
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
              <Title size={32}>Closed by you</Title>
              {closed.map((club) => (
                <View key={club.id} style={{ gap: 6 }}>
                  <Line size={14}>
                    {club.name} · can come back until {dayText(club.restoreBy)}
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
        refreshControl={pull}
        onEndReached={() => {
          if (tab === "reads" && readsFound.hasNextPage && !readsFound.isFetchingNextPage)
            void readsFound.fetchNextPage();
        }}
      />

      {making === "club" ? (
        <ClubSheet
          onClose={() => setMaking(null)}
          onSaved={(club) => {
            setMaking(null);
            openTab("clubs");
            router.push(clubPath(club.id));
          }}
        />
      ) : null}
      {making === "read" ? (
        <StartReadSheet
          onClose={() => setMaking(null)}
          onStarted={(readId) => {
            setMaking(null);
            openTab("reads");
            router.push(`/reads/${readId}/lead`);
          }}
        />
      ) : null}
    </Screen>
  );
}
