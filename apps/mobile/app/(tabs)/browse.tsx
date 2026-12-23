import { PullScroll } from "@/components/ui/pull-scroll";
import { Screen } from "@/components/ui/screen";
import { keys, useDiscover, useRecommendations } from "@foxing/client";
import { type Href, useRouter } from "expo-router";
import { MagnifyingGlass, Sparkle } from "phosphor-react-native";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import {
  BrowseBy,
  ChipRow,
  ReadMiniCard,
  TodaysPickHero,
} from "@/components/discover/discover-sections";
import { ErrorState } from "@/components/ui/error-state";
import { SectionBlock } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { useJoinable } from "@/lib/store";
import { BookRow } from "@/components/book/book-row";

const LINKS: [label: string, href: Href][] = [
  ["Writers", "/writers"],
  ["Book of the Month", "/botm"],
  ["Book club picks", "/picks"],
  ["Awards", "/awards"],
  ["Journal", "/journal"],
];

export default function Discover() {
  const colors = useColors();
  const router = useRouter();
  const discover = useDiscover();
  const recs = useRecommendations();

  const openBook = (slug: string) => router.push(`/book/${slug}`);
  const openFilter = (
    type: "subject" | "era" | "length",
    { slug, label }: { slug: string; label: string },
  ) =>
    router.push(
      `/discover/filter?type=${type}&value=${encodeURIComponent(slug)}&label=${encodeURIComponent(label)}`,
    );

  const page = discover.data;
  const reads = useJoinable(page?.reads ?? []);
  const recommended = recs.data?.recommendations ?? [];

  return (
    <Screen>
      <Text
        accessibilityRole="header"
        style={{
          fontFamily: Fonts.displayBold,
          fontSize: 22,
          color: colors.textPrimary,
          paddingHorizontal: 16,
          paddingTop: 8,
        }}
      >
        Discover
      </Text>
      <PullScroll refresh={[keys.discover, keys.recommendations]}>
        <View className="px-4 pt-2 pb-3">
          <Pressable
            onPress={() => router.push("/search")}
            accessibilityRole="button"
            accessibilityLabel="Search for books or authors"
            className="flex-row items-center"
            style={{
              backgroundColor: colors.bgSurface,
              borderColor: colors.borderSubtle,
              borderWidth: 1,
              borderRadius: 12,
              paddingHorizontal: 12,
              paddingVertical: 10,
              gap: 8,
            }}
          >
            <MagnifyingGlass color={colors.textTertiary} size={16} />
            <Text style={{ fontFamily: Fonts.body, fontSize: 15, color: colors.textTertiary }}>
              Search for books or authors
            </Text>
          </Pressable>
        </View>

        {discover.isPending ? (
          <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
        ) : null}
        {discover.isError && !page ? <ErrorState query={discover} /> : null}

        {page?.todaysPick ? (
          <TodaysPickHero
            book={page.todaysPick.book}
            onOpen={() => openBook(page.todaysPick!.book.slug)}
          />
        ) : null}

        {page && page.genres.length > 0 ? (
          <ChipRow
            title="Browse by genre"
            chips={page.genres.map((g) => ({ slug: g.subject, label: g.label }))}
            onPress={(genre) => openFilter("subject", genre)}
          />
        ) : null}

        <View style={{ marginTop: 12 }}>
          <Pressable
            onPress={() => router.push("/find-next-book")}
            accessibilityRole="button"
            accessibilityLabel="What are you in the mood for?"
            className="mx-4 p-3 rounded-2xl flex-row items-center justify-between"
            style={{ backgroundColor: colors.brandSubtle }}
          >
            <View style={{ flex: 1 }}>
              <Text
                style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.brandSubtleText }}
              >
                What are you in the mood for?
              </Text>
              <Text
                style={{
                  fontFamily: Fonts.ui,
                  fontSize: 12,
                  color: colors.brandSubtleText,
                  marginTop: 2,
                  opacity: 0.85,
                }}
              >
                Find your next book →
              </Text>
            </View>
            <Sparkle color={colors.brandSubtleText} size={18} />
          </Pressable>
        </View>

        <View className="flex-row flex-wrap mx-4 mt-3" style={{ gap: 10 }}>
          {LINKS.map(([label, href]) => (
            <Pressable
              key={label}
              onPress={() => router.push(href)}
              accessibilityRole="button"
              className="p-3 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
              style={{ flexGrow: 1, flexBasis: "30%" }}
            >
              <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.textPrimary }}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>

        <BookRow title="Recommended for you" books={recommended} onOpen={openBook} />
        {page ? (
          <>
            <BookRow title="Staff picks" books={page.staffPicks} onOpen={openBook} />
            <BookRow title="Popular this month" books={page.trending} onOpen={openBook} />
            <BookRow title="Award winners" books={page.awardWinners} onOpen={openBook} />
            <BookRow title="New to Foxing" books={page.newest} onOpen={openBook} />
            <BrowseBy eras={page.eras} lengths={page.lengths} onPick={openFilter} />
          </>
        ) : null}

        {reads.length > 0 ? (
          <SectionBlock title="Reads to join">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}
            >
              {reads.map((r) => (
                <ReadMiniCard key={r.id} read={r} onPress={() => router.push(`/reads/${r.id}`)} />
              ))}
            </ScrollView>
          </SectionBlock>
        ) : null}
      </PullScroll>
    </Screen>
  );
}
