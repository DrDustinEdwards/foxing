import { PullScroll } from "@/components/ui/pull-scroll";
import { Screen } from "@/components/ui/screen";
import { keys, useDiscover, useRecommendations } from "@foxing/client";
import { useRouter } from "expo-router";
import { MagnifyingGlass, Sparkle } from "phosphor-react-native";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import {
  BrowseBy,
  ChipRow,
  ReadMiniCard,
  SectionRow,
  TodaysPickHero,
} from "@/components/discover/discover-sections";
import { SectionBlock } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { useJoinable } from "@/lib/store";

export default function Discover() {
  const colors = useColors();
  const router = useRouter();
  const discover = useDiscover();
  const recs = useRecommendations();

  const openBook = (slug: string) => router.push(`/book/${slug}` as never);
  const openFilter = (type: "subject" | "era" | "length", value: string, label: string) =>
    router.push(
      `/discover/filter?type=${type}&value=${encodeURIComponent(value)}&label=${encodeURIComponent(label)}` as never,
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
            onPress={() => router.push("/search" as never)}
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
        {discover.isError ? (
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 13,
              color: colors.textSecondary,
              marginHorizontal: 16,
            }}
          >
            Couldn't load Discover. Pull down to try again.
          </Text>
        ) : null}

        {page?.todaysPick ? (
          <TodaysPickHero
            book={page.todaysPick.book}
            onOpen={() => openBook(page.todaysPick!.book.slug)}
          />
        ) : null}

        {page && page.genres.length > 0 ? (
          <ChipRow
            title="Browse by genre"
            values={page.genres.map((g) => g.subject)}
            onPress={(subject) => openFilter("subject", subject, subject)}
          />
        ) : null}

        <View style={{ marginTop: 12 }}>
          <Pressable
            onPress={() => router.push("/find-next-book" as never)}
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
          {[
            ["Writers", "/writers"],
            ["Book of the Month", "/botm"],
            ["Book club picks", "/picks"],
            ["Awards", "/awards"],
            ["Journal", "/journal"],
          ].map(([label, href]) => (
            <Pressable
              key={href}
              onPress={() => router.push(href as never)}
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

        {recommended.length > 0 ? (
          <SectionRow title="Recommended for you" books={recommended} onPressBook={openBook} />
        ) : null}
        {page && page.staffPicks.length > 0 ? (
          <SectionRow title="Staff picks" books={page.staffPicks} onPressBook={openBook} />
        ) : null}
        {page && page.trending.length > 0 ? (
          <SectionRow title="Popular this month" books={page.trending} onPressBook={openBook} />
        ) : null}
        {page && page.awardWinners.length > 0 ? (
          <SectionRow title="Award winners" books={page.awardWinners} onPressBook={openBook} />
        ) : null}
        {page && page.newest.length > 0 ? (
          <SectionRow title="New to Foxing" books={page.newest} onPressBook={openBook} />
        ) : null}

        {page ? (
          <BrowseBy
            eras={page.eras}
            lengths={page.lengths}
            onPick={(type, slug, label) => openFilter(type, slug, label)}
          />
        ) : null}

        {reads.length > 0 ? (
          <SectionBlock title="Reads to join">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}
            >
              {reads.map((r) => (
                <ReadMiniCard
                  key={r.id}
                  read={r}
                  onPress={() => router.push(`/reads/${r.id}` as never)}
                />
              ))}
            </ScrollView>
          </SectionBlock>
        ) : null}
      </PullScroll>
    </Screen>
  );
}
