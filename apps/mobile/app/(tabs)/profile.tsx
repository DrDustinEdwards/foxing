import { Screen } from "@/components/ui/screen";
import {
  failedRequestMessage,
  useLibrary,
  useMe,
  useMyAnnotations,
  useGoals,
  useNotifications,
  goalIsCurrent,
  usePeople,
  useStats,
} from "@foxing/client";
import { useState } from "react";
import { Alert, View, Text, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { type Href, useRouter } from "expo-router";
import { ErrorState } from "@/components/ui/error-state";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { bookPath } from "@/lib/book-path";
import { signOutAndClear } from "@/lib/sign-out";
import { EditProfileSheet } from "@/components/profile/edit-profile-sheet";
import { Button } from "@/components/ui/button";
import { ReadingCard } from "@/components/profile/reading-card";
import { ProfileHeader } from "@/components/profile/profile-header";
import { RecentHighlightsSection } from "@/components/profile/recent-highlights-section";
import { Problem } from "@/components/ui/form-parts";
import { StatTile } from "@/components/profile/stat-tile";
import { StatBlock, StatLine } from "@/components/profile/stat-block";
import { SectionBlock } from "@/components/ui/section-label";

import { ProgressBar } from "@/components/ui/progress-bar";
import { Title } from "@/components/ui/title";
import { UpgradeSheet } from "@/components/reader/upgrade-sheet";

const YOUR_READING: [label: string, href: Href][] = [
  ["Stats", "/stats"],
  ["Goals", "/goals"],
  ["Year in reading", "/year-in-reading"],
  ["Diary", "/diary"],
  ["Timeline", "/reading-timeline"],
  ["Lists", "/lists"],
];
const KEPT: [label: string, href: Href][] = [
  ["Highlights", "/highlights"],
  ["Commonplace book", "/commonplace"],
  ["Vocabulary", "/vocabulary"],
  ["Your writing", "/writer-page"],
];

export default function ProfileScreen() {
  const colors = useColors();
  const router = useRouter();
  const me = useMe();
  const profile = me.data?.profile ?? null;
  const statsQuery = useStats();
  const stats = statsQuery.data;
  const following = usePeople("following");
  const followers = usePeople("followers");
  const missing = [statsQuery, following, followers].find((q) => q.isError && !q.data);
  const highlights = (useMyAnnotations(["highlight"]).data?.pages[0]?.notes ?? []).slice(0, 3);
  const unread = useNotifications().data?.unread ?? 0;
  const [now] = useState(() => new Date());
  const goal = useGoals().data?.find(
    ({ goal: g }) => g.type === "books" && g.periodType === "year" && goalIsCurrent(g, now),
  );
  const [editing, setEditing] = useState(false);
  const [plus, setPlus] = useState(false);
  const reading = useLibrary("reading").data?.pages[0].books[0];

  const signOut = async () => {
    try {
      await signOutAndClear();
    } catch {
      Alert.alert("Couldn't sign out", "Check your connection and try again.");
    }
  };

  const rows = (items: [string, Href, (number | string)?][]) => (
    <View style={{ gap: 6 }}>
      {items.map(([label, href, value]) => (
        <Pressable
          key={label}
          onPress={() => router.push(href)}
          accessibilityRole="link"
          className="flex-row items-center justify-between rounded-lg px-4 bg-bg-surface-light dark:bg-bg-surface-dark"
          style={{ minHeight: 56, gap: 12 }}
        >
          <Text style={{ fontFamily: Fonts.strong, fontSize: 17, color: colors.textPrimary }}>
            {label}
          </Text>
          {value !== undefined ? (
            <Text style={{ fontFamily: Fonts.ui, fontSize: 15, color: colors.textSecondary }}>
              {value}
            </Text>
          ) : null}
        </Pressable>
      ))}
    </View>
  );

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
        <View className="flex-row items-center justify-between" style={{ minHeight: 44 }}>
          <Text style={{ fontFamily: Fonts.wordmark, fontSize: 24, color: colors.textPrimary }}>
            Foxing
          </Text>
          <Pressable
            onPress={() => router.push("/settings")}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Open settings"
          >
            <Text style={{ fontFamily: Fonts.strong, fontSize: 16, color: colors.textPrimary }}>
              Settings
            </Text>
          </Pressable>
        </View>
        {!profile ? (
          me.isError ? (
            <ErrorState query={me} />
          ) : (
            <ActivityIndicator color={colors.brandUi} />
          )
        ) : (
          <>
            <ProfileHeader profile={profile}>
              <Button label="Edit profile" quiet onPress={() => setEditing(true)} />
            </ProfileHeader>

            <View className="flex-row" style={{ gap: 6 }}>
              <StatTile
                value={stats?.finishedThisYear}
                label="books this year"
                onPress={() => router.push("/(tabs)/library")}
              />
              <StatTile value={stats?.streak.currentStreak} label="day streak" />
              <StatTile
                value={stats?.streak.totalHighlights}
                label="highlights"
                onPress={() => router.push("/highlights")}
              />
            </View>
            <Problem error={missing && failedRequestMessage(missing.error)} />

            {goal ? (
              <Pressable
                onPress={() => router.push("/goals")}
                accessibilityRole="link"
                accessibilityLabel={`Goal: ${goal.progress} of ${goal.goal.target} books`}
                className="rounded-lg p-5 mt-2 bg-bg-surface-light dark:bg-bg-surface-dark"
                style={{ gap: 14 }}
              >
                <View className="flex-row items-end justify-between" style={{ gap: 12 }}>
                  <Title size={32} accessibilityRole="text">
                    {`Goal: ${goal.goal.target} books`}
                  </Title>
                  <Text style={{ fontFamily: Fonts.ui, fontSize: 15, color: colors.textSecondary }}>
                    {goal.progress} of {goal.goal.target}
                  </Text>
                </View>
                <ProgressBar ratio={goal.progress / goal.goal.target} />
              </Pressable>
            ) : null}

            {reading ? (
              <SectionBlock inset={0} title="Currently reading">
                <ReadingCard
                  book={reading}
                  onPress={() => router.push(bookPath({ ...reading, id: reading.bookId }))}
                />
              </SectionBlock>
            ) : null}

            <SectionBlock inset={0} title="Your reading">
              {rows(YOUR_READING)}
            </SectionBlock>
            <SectionBlock inset={0} title="What you kept">
              {rows(KEPT)}
            </SectionBlock>
            <SectionBlock inset={0} title="People">
              {rows([
                ["Messages", "/messages"],
                ["Notifications", "/notifications", unread > 0 ? `${unread} new` : undefined],
                ["Following", "/follows?tab=following", following.data?.pages[0].total],
                ["Followers", "/follows?tab=followers", followers.data?.pages[0].total],
                ["Feed", "/feed"],
              ])}
            </SectionBlock>

            {stats ? (
              <SectionBlock inset={0} title="Reading stats">
                <View className="rounded-lg p-4 bg-bg-surface-light dark:bg-bg-surface-dark">
                  <StatBlock heading="All time">
                    <StatLine
                      value={`${stats.streak.totalBooksFinished}`}
                      label={stats.streak.totalBooksFinished === 1 ? "book total" : "books total"}
                    />
                    <StatLine
                      value={`${stats.streak.longestStreak}`}
                      label={"day longest streak"}
                    />
                    <StatLine value={`${stats.streak.totalPagesRead}`} label="pages read" />
                  </StatBlock>
                </View>
              </SectionBlock>
            ) : null}

            {highlights.length > 0 ? (
              <RecentHighlightsSection
                highlights={highlights}
                onViewAll={() => router.push("/highlights")}
              />
            ) : null}

            {profile.subscriptionTier === "free" ? (
              <View
                className="flex-row items-center rounded-lg p-4 mt-6"
                style={{ backgroundColor: colors.bgSunken, gap: 12 }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    style={{ fontFamily: Fonts.strong, fontSize: 17, color: colors.textPrimary }}
                  >
                    Foxing Plus
                  </Text>
                  <Text style={{ fontFamily: Fonts.ui, fontSize: 14, color: colors.textPrimary }}>
                    Adds the reading helper.
                  </Text>
                </View>
                <Button label="See Plus" quiet onPress={() => setPlus(true)} />
              </View>
            ) : null}

            <View className="mt-4">
              <Button
                wide
                quiet
                label="Sign out"
                accessibilityLabel="Sign out of Foxing"
                onPress={() => void signOut()}
              />
            </View>
          </>
        )}
      </ScrollView>

      {profile && editing ? (
        <EditProfileSheet profile={profile} onClose={() => setEditing(false)} />
      ) : null}
      <UpgradeSheet visible={plus} onClose={() => setPlus(false)} feature={null} />
    </Screen>
  );
}
