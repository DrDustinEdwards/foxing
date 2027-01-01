import type { BookCard } from "@foxing/types";
import { PullScroll } from "@/components/ui/pull-scroll";
import { Screen } from "@/components/ui/screen";
import { keys, useDiscover, useRecommendations } from "@foxing/client";
import { type Href, useRouter } from "expo-router";
import { MagnifyingGlass } from "phosphor-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import {
  BrowseBy,
  ChipRow,
  ClubBlock,
  TodaysPickHero,
} from "@/components/discover/discover-sections";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { SectionBlock } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { useJoinable } from "@/lib/store";
import { WRITERS_OPEN } from "@foxing/client/not-open";
import { useWritersIndex } from "@foxing/client/writers";
import { screenOpen } from "@/lib/closed-screens";
import { AddBookSheet } from "@/components/library/add-book-sheet";
import { releaseRow } from "@/lib/club-words";
import { ListCard } from "@/components/reads/list-card";
import { Line } from "@/components/ui/form-parts";
import { Pill } from "@/components/ui/pill";
import { TabHead } from "@/components/ui/tab-head";
import { BookRow } from "@/components/book/book-row";

const LINKS = (
  [
    ["Writers", "/writers"],
    ["Book of the Month", "/botm"],
    ["Book club picks", "/picks"],
    ["Awards", "/awards"],
    ["Journal", "/journal"],
  ] satisfies [label: string, href: Href][]
).filter(([, href]) => screenOpen(href));

const ALL_KINDS = [
  ["all", "Everything"],
  ["classics", "Classics"],
  ["clubs", "Clubs"],
  ["writers", "Writers"],
] as const;
type Kind = (typeof ALL_KINDS)[number][0];
const KINDS = ALL_KINDS.filter(([kind]) => kind !== "writers" || WRITERS_OPEN);

export default function Discover() {
  const colors = useColors();
  const router = useRouter();
  const discover = useDiscover();
  const recs = useRecommendations();
  const writers = useWritersIndex();
  const [kind, setKind] = useState<Kind>("all");
  const [adding, setAdding] = useState(false);

  const openBook = (slug: string) => router.push(`/book/${slug}`);
  const openFilter = (
    type: "subject" | "era" | "length",
    { slug, label }: { slug: string; label: string },
  ) =>
    router.push(
      `/discover/filter?type=${type}&value=${encodeURIComponent(slug)}&label=${encodeURIComponent(label)}`,
    );

  const page = discover.data;
  /** What the chosen filter shows waits on this. */
  const asked = kind === "writers" ? writers : discover;
  const reads = useJoinable(page?.reads ?? []);
  const recommended = recs.data?.recommendations ?? [];
  const chapters = writers.data?.newest.slice(0, 3) ?? [];
  const books = kind === "all" || kind === "classics";
  // A free classic is a book Foxing has the text of.
  const shelf = (list: BookCard[]) => (kind === "classics" ? list.filter((b) => b.readable) : list);

  return (
    <Screen>
      <PullScroll refresh={[keys.discover, keys.recommendations, keys.writersIndex]}>
        <TabHead headline="Books" />
        <View className="px-4" style={{ gap: 10 }}>
          <Pressable
            onPress={() => router.push("/search")}
            accessibilityRole="button"
            accessibilityLabel="Search for books or authors"
            className="flex-row items-center rounded-lg px-4"
            style={{ backgroundColor: colors.bgSurface, minHeight: 56, gap: 12 }}
          >
            <MagnifyingGlass color={colors.textSecondary} size={20} />
            <Text style={{ fontFamily: Fonts.ui, fontSize: 17, color: colors.textSecondary }}>
              Books and authors
            </Text>
          </Pressable>
          <View className="flex-row flex-wrap" style={{ gap: 6 }}>
            {KINDS.map(([key, label]) => (
              <Pill
                key={key}
                snug
                label={label}
                active={kind === key}
                onPress={() => setKind(key)}
              />
            ))}
          </View>
        </View>

        {asked.isPending ? (
          <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
        ) : null}
        {asked.isError && !asked.data ? <ErrorState query={asked} /> : null}

        {kind === "all" && page?.todaysPick ? (
          <TodaysPickHero
            book={page.todaysPick.book}
            onOpen={() => openBook(page.todaysPick!.book.slug)}
          />
        ) : null}

        {(kind === "all" || kind === "clubs") && reads.length > 0 ? (
          <SectionBlock title="Clubs to join">
            {reads.slice(0, kind === "clubs" ? reads.length : 3).map((r) => (
              <ClubBlock key={r.id} read={r} onPress={() => router.push(`/reads/${r.id}`)} />
            ))}
          </SectionBlock>
        ) : null}

        {(kind === "all" || kind === "writers") && chapters.length > 0 ? (
          <SectionBlock title="New chapters from writers" inset={16}>
            <View style={{ paddingHorizontal: 12 }}>
              {chapters.map((r) => (
                <ListCard key={r.book.id} row={releaseRow(r, null)} />
              ))}
            </View>
          </SectionBlock>
        ) : null}

        {(kind === "clubs" && page && reads.length === 0) ||
        (kind === "writers" && writers.data && chapters.length === 0) ? (
          <Line size={15} style={{ paddingHorizontal: 20, marginTop: 8 }}>
            {kind === "clubs" ? "No clubs to join right now." : "No new chapters right now."}
          </Line>
        ) : null}

        {books ? (
          <>
            {kind === "all" ? (
              <BookRow title="Recommended for you" books={recommended} onOpen={openBook} />
            ) : null}
            {page ? (
              <>
                <BookRow title="Staff picks" books={shelf(page.staffPicks)} onOpen={openBook} />
                <BookRow
                  title="Popular this month"
                  books={shelf(page.trending)}
                  onOpen={openBook}
                />
                <BookRow title="Award winners" books={shelf(page.awardWinners)} onOpen={openBook} />
                <BookRow title="New to Foxing" books={shelf(page.newest)} onOpen={openBook} />
                {page.genres.length > 0 ? (
                  <ChipRow
                    title="Browse by genre"
                    chips={page.genres.map((g) => ({ slug: g.subject, label: g.label }))}
                    onPress={(genre) => openFilter("subject", genre)}
                  />
                ) : null}
                <BrowseBy eras={page.eras} lengths={page.lengths} onPick={openFilter} />
              </>
            ) : null}
          </>
        ) : null}

        <View className="mx-4 mt-6 flex-row flex-wrap" style={{ gap: 6 }}>
          {[["By mood", "/find-next-book"] as const, ...LINKS].map(([label, href]) => (
            <Pressable
              key={label}
              onPress={() => router.push(href)}
              accessibilityRole="button"
              className={`${CARD} px-4 justify-center`}
              style={{ minHeight: 56, flexBasis: "45%", flexGrow: 1, paddingVertical: 8 }}
            >
              <Text style={{ fontFamily: Fonts.strong, fontSize: 16, color: colors.textPrimary }}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>

        <View
          className="mx-4 mt-3 mb-4 rounded-lg flex-row items-center p-4"
          style={{ backgroundColor: colors.bgSunken, gap: 12 }}
        >
          <Text
            style={{
              flex: 1,
              fontFamily: Fonts.strong,
              fontSize: 16,
              lineHeight: 23,
              color: colors.textPrimary,
            }}
          >
            Not here? Bring your own ebook. It stays private to you.
          </Text>
          <Button
            tone="white"
            label="Add"
            accessibilityLabel="Add a book"
            onPress={() => setAdding(true)}
          />
        </View>
      </PullScroll>

      {adding ? (
        <AddBookSheet
          onClose={() => setAdding(false)}
          onBrowse={() => setAdding(false)}
          onSearch={(title) => {
            setAdding(false);
            router.push({ pathname: "/search", params: { q: title } });
          }}
          onUploaded={() => {
            setAdding(false);
            router.push("/(tabs)/library?shelf=reading");
          }}
          onMatch={(slug) => {
            setAdding(false);
            openBook(slug);
          }}
        />
      ) : null}
    </Screen>
  );
}
