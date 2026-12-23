import { Screen } from "@/components/ui/screen";
import {
  failedRequestMessage,
  useLibrary,
  useMe,
  useMyAnnotations,
  usePeople,
  useStats,
} from "@foxing/client";
import { useState } from "react";
import { Alert, View, Text, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { type Href, useRouter } from "expo-router";
import { SignOut, GearSix } from "phosphor-react-native";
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
import { Divider, StatTile } from "@/components/profile/stat-tile";
import { StatBlock, StatLine } from "@/components/profile/stat-block";
import { SectionBlock } from "@/components/ui/section-label";

const LINKS: { label: string; href: Href }[] = [
  { label: "Diary", href: "/diary" },
  { label: "Goals", href: "/goals" },
  { label: "Year in reading", href: "/year-in-reading" },
  { label: "Lists", href: "/lists" },
  { label: "Highlights", href: "/highlights" },
  { label: "Commonplace", href: "/commonplace" },
  { label: "Vocabulary", href: "/vocabulary" },
  { label: "Timeline", href: "/reading-timeline" },
  { label: "Feed", href: "/feed" },
  { label: "Messages", href: "/messages" },
  { label: "Your writing", href: "/writer-page" },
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
  const [editing, setEditing] = useState(false);
  const reading = useLibrary("reading").data?.pages[0].books[0];

  const signOut = async () => {
    try {
      await signOutAndClear();
    } catch {
      Alert.alert("Couldn't sign out", "Check your connection and try again.");
    }
  };

  return (
    <Screen>
      <View className="flex-row items-center justify-end px-3 pt-2">
        <Pressable
          onPress={() => router.push("/settings")}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Open settings"
          style={{ padding: 6 }}
        >
          <GearSix color={colors.textPrimary} size={22} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
        {!profile ? (
          me.isError ? (
            <ErrorState query={me} />
          ) : (
            <ActivityIndicator color={colors.brandUi} />
          )
        ) : (
          <>
            <ProfileHeader profile={profile}>
              <View className="mt-4">
                <Button label="Edit profile" quiet onPress={() => setEditing(true)} />
              </View>
            </ProfileHeader>

            <View
              className="flex-row mb-6 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
              style={{ paddingVertical: 14 }}
            >
              <StatTile
                value={stats?.streak.totalBooksFinished}
                label="Books"
                onPress={() => router.push("/(tabs)/library")}
              />
              <Divider />
              <StatTile
                value={stats?.streak.totalHighlights}
                label="Highlights"
                onPress={() => router.push("/highlights")}
              />
              <Divider />
              <StatTile
                value={following.data?.pages[0].total}
                label="Following"
                onPress={() => router.push("/follows?tab=following")}
              />
              <Divider />
              <StatTile
                value={followers.data?.pages[0].total}
                label="Followers"
                onPress={() => router.push("/follows?tab=followers")}
              />
            </View>
            <Problem error={missing && failedRequestMessage(missing.error)} />

            {reading ? (
              <SectionBlock inset={0} title="Currently reading">
                <ReadingCard
                  book={reading}
                  onPress={() => router.push(bookPath({ ...reading, id: reading.bookId }))}
                />
              </SectionBlock>
            ) : null}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, marginBottom: 16 }}
            >
              {LINKS.map((l) => (
                <Pressable
                  key={l.label}
                  onPress={() => router.push(l.href)}
                  accessibilityRole="link"
                  className="px-3 py-2 rounded-full border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
                >
                  <Text
                    style={{ fontFamily: Fonts.uiMedium, fontSize: 12, color: colors.textPrimary }}
                  >
                    {l.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            {stats ? (
              <SectionBlock
                inset={0}
                title="Reading stats"
                action={{ label: "View goals", onPress: () => router.push("/goals") }}
              >
                <View className="rounded-2xl p-4 border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark">
                  <StatBlock heading="This year">
                    <StatLine
                      value={`${stats.finishedThisYear}`}
                      label={stats.finishedThisYear === 1 ? "book" : "books"}
                    />
                    <StatLine value={`${stats.streak.currentStreak}`} label="day streak" />
                  </StatBlock>
                  <View
                    style={{ height: 1, backgroundColor: colors.borderSubtle, marginVertical: 14 }}
                  />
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

            <Pressable
              onPress={() => void signOut()}
              accessibilityRole="button"
              accessibilityLabel="Sign out of Foxing"
              className="flex-row justify-center items-center gap-2 rounded-xl py-4 border border-border-subtle-light dark:border-border-subtle-dark bg-bg-surface-light dark:bg-bg-surface-dark"
            >
              <SignOut color={colors.error} size={16} />
              <Text style={{ fontFamily: Fonts.uiMedium, color: colors.error }}>Sign out</Text>
            </Pressable>
          </>
        )}
      </ScrollView>

      {profile && editing ? (
        <EditProfileSheet profile={profile} onClose={() => setEditing(false)} />
      ) : null}
    </Screen>
  );
}
