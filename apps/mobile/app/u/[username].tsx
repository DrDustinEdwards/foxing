import { Button } from "@/components/ui/button";
import { useCloseFriend, useProfilePage } from "@foxing/client";
import type * as W from "@foxing/types";
import { View, Text, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { Screen } from "@/components/ui/screen";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Lock } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { ErrorState, isNotFound } from "@/components/ui/error-state";
import { BackHeader } from "@/components/ui/back-header";
import { Avatar } from "@/components/ui/avatar";
import { CoverBox } from "@/components/book/cover-box";
import { FollowButton } from "@/components/profile/follow-button";
import { ReportButton } from "@/components/safety/report-button";
import { Divider, StatTile } from "@/components/profile/stat-tile";
import { SectionLabel } from "@/components/ui/section-label";

export default function ProfileScreen() {
  const colors = useColors();
  const router = useRouter();
  const { username } = useLocalSearchParams<{ username: string }>();
  const query = useProfilePage(username ?? "");
  const page = query.data;

  return (
    <Screen>
      <BackHeader title="Profile">
        {page && !page.isPrivate ? (
          <ReportButton
            person={page.profile}
            targetType="profile"
            targetId={page.profile.id}
            onBlocked={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
          />
        ) : null}
      </BackHeader>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
        {query.isPending ? (
          <View className="py-12 items-center">
            <ActivityIndicator color={colors.brandUi} />
          </View>
        ) : !page && !isNotFound(query.error) ? (
          <ErrorState onRetry={() => void query.refetch()} />
        ) : !page ? (
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 14,
              color: colors.textTertiary,
              textAlign: "center",
              paddingVertical: 48,
            }}
          >
            No reader named @{username}.
          </Text>
        ) : page.isPrivate ? (
          <View className="items-center py-8">
            <Avatar profile={{ ...page.profile }} size={80} />
            <Text
              style={{
                fontFamily: Fonts.displayBold,
                fontSize: 22,
                color: colors.textPrimary,
                marginTop: 14,
              }}
            >
              {page.profile.displayName ?? page.profile.username}
            </Text>
            <View className="flex-row items-center mt-3" style={{ gap: 6 }}>
              <Lock color={colors.textTertiary} size={14} />
              <Text style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textTertiary }}>
                This profile is private.
              </Text>
            </View>
          </View>
        ) : (
          <PublicProfile page={page} />
        )}
      </ScrollView>
    </Screen>
  );
}

function PublicProfile({ page }: { page: Extract<W.ProfilePage, { isPrivate: false }> }) {
  const colors = useColors();
  const router = useRouter();
  const closeFriend = useCloseFriend();
  const { profile } = page;
  const openBook = (slug: string) => router.push(`/book/${slug}` as never);

  return (
    <>
      <View className="items-center mb-6">
        <Avatar profile={profile} size={80} />
        <Text
          style={{
            fontFamily: Fonts.displayBold,
            fontSize: 22,
            color: colors.textPrimary,
            marginTop: 14,
          }}
        >
          {profile.displayName ?? profile.username}
        </Text>
        <Text
          style={{ fontFamily: Fonts.mono, fontSize: 13, color: colors.textTertiary, marginTop: 2 }}
        >
          @{profile.username}
        </Text>
        {profile.bio ? (
          <Text
            style={{
              fontFamily: Fonts.body,
              fontSize: 14,
              color: colors.textSecondary,
              marginTop: 10,
              textAlign: "center",
              lineHeight: 20,
              paddingHorizontal: 16,
            }}
          >
            {profile.bio}
          </Text>
        ) : null}
        {page.hasWriterPage ? (
          <Text
            accessibilityRole="link"
            onPress={() => router.push(`/writers/${profile.username}` as never)}
            style={{
              fontFamily: Fonts.uiMedium,
              fontSize: 14,
              color: colors.brandText,
              paddingTop: 12,
            }}
          >
            Books by {profile.displayName ?? profile.username}
          </Text>
        ) : null}
        {!page.isOwner ? (
          <View
            style={{
              marginTop: 14,
              flexDirection: "row",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: 8,
            }}
          >
            <FollowButton userId={profile.id} isFollowing={page.isFollowing} />
            {/* Whether this reader can be written to is said on the messages screen, which never says why not. */}
            <Button
              quiet
              label="Message"
              accessibilityLabel={`Message ${profile.displayName ?? profile.username}`}
              onPress={() => router.push(`/messages?to=${profile.id}`)}
            />
            {page.isFollowing ? (
              <Pressable
                onPress={() =>
                  closeFriend.fire({ userId: profile.id, on: !page.viewerHasAsCloseFriend })
                }
                accessibilityRole="switch"
                accessibilityState={{ checked: page.viewerHasAsCloseFriend }}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: page.viewerHasAsCloseFriend
                    ? colors.borderBrand
                    : colors.borderInteractive,
                  backgroundColor: page.viewerHasAsCloseFriend
                    ? colors.bgSelected
                    : colors.bgSurface,
                }}
              >
                <Text
                  style={{ fontFamily: Fonts.uiMedium, color: colors.textPrimary, fontSize: 13 }}
                >
                  {page.viewerHasAsCloseFriend ? "Close friend" : "Add to close friends"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>

      <View
        className="flex-row mb-6 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
        style={{ paddingVertical: 14 }}
      >
        <StatTile value={page.booksRead} label="Books" />
        <Divider />
        <StatTile value={page.highlightCount} label="Highlights" />
        <Divider />
        <StatTile
          value={page.followingCount}
          label="Following"
          onPress={page.isOwner ? () => router.push("/follows?tab=following" as never) : undefined}
        />
        <Divider />
        <StatTile
          value={page.followerCount}
          label="Followers"
          onPress={page.isOwner ? () => router.push("/follows?tab=followers" as never) : undefined}
        />
      </View>

      {page.currentlyReading.length > 0 ? (
        <Section title="Currently reading">
          {page.currentlyReading.map((b) => (
            <Pressable
              key={b.bookId}
              onPress={() => openBook(b.slug)}
              accessibilityRole="link"
              className="flex-row rounded-2xl p-3 mb-2 border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
            >
              <Cover uri={b.coverUrl} />
              <View style={{ flex: 1, justifyContent: "center" }}>
                <Text
                  style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: colors.textPrimary }}
                  numberOfLines={2}
                >
                  {b.title}
                </Text>
                <Text
                  style={{
                    fontFamily: Fonts.ui,
                    fontSize: 12,
                    color: colors.textTertiary,
                    marginTop: 2,
                  }}
                  numberOfLines={1}
                >
                  {b.author}
                </Text>
                <View
                  style={{
                    marginTop: 10,
                    height: 4,
                    borderRadius: 2,
                    backgroundColor: colors.bgSunken,
                  }}
                >
                  <View
                    style={{
                      height: 4,
                      borderRadius: 2,
                      backgroundColor: colors.brandUi,
                      width: `${Math.max(0, Math.min(100, Math.round(b.progressPct)))}%`,
                    }}
                  />
                </View>
              </View>
            </Pressable>
          ))}
        </Section>
      ) : null}

      <BookStrip title="Finished" books={page.finishedBooks} onOpen={openBook} />

      {page.publicHighlights.length > 0 ? (
        <Section title="Highlights">
          {page.publicHighlights.map((h) => (
            <Pressable
              accessibilityRole="button"
              key={h.id}
              onPress={() => h.bookSlug && openBook(h.bookSlug)}
              className="p-3 mb-2 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
            >
              <Text
                style={{
                  fontFamily: Fonts.bodyItalic,
                  fontSize: 13,
                  color: colors.textPrimary,
                  lineHeight: 19,
                }}
                numberOfLines={4}
              >
                "{h.selectedText}"
              </Text>
              {h.bookTitle ? (
                <Text
                  style={{
                    fontFamily: Fonts.ui,
                    fontSize: 11,
                    color: colors.textTertiary,
                    marginTop: 6,
                  }}
                  numberOfLines={1}
                >
                  {h.bookTitle}
                </Text>
              ) : null}
            </Pressable>
          ))}
        </Section>
      ) : null}

      {page.lists.length > 0 ? (
        <Section title="Lists">
          {page.lists.map((l) => (
            <Pressable
              key={l.id}
              onPress={() => router.push(`/lists/${l.id}` as never)}
              accessibilityRole="link"
              className="p-3 mb-2 rounded-xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
            >
              <Text
                style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.textPrimary }}
                numberOfLines={1}
              >
                {l.title}
              </Text>
              {l.description ? (
                <Text
                  style={{
                    fontFamily: Fonts.ui,
                    fontSize: 12,
                    color: colors.textTertiary,
                    marginTop: 2,
                  }}
                  numberOfLines={2}
                >
                  {l.description}
                </Text>
              ) : null}
            </Pressable>
          ))}
        </Section>
      ) : null}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginBottom: 20 }}>
      <SectionLabel style={{ marginBottom: 10 }}>{title}</SectionLabel>
      {children}
    </View>
  );
}

function BookStrip({
  title,
  books,
  onOpen,
}: {
  title: string;
  books: W.ProfileBook[];
  onOpen: (slug: string) => void;
}) {
  const colors = useColors();
  if (books.length === 0) return null;
  return (
    <Section title={title}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 10 }}
      >
        {books.map((b) => (
          <Pressable
            key={b.bookId}
            onPress={() => onOpen(b.slug)}
            accessibilityRole="link"
            accessibilityLabel={`${b.title} by ${b.author}`}
            style={{ width: 84 }}
          >
            <Cover uri={b.coverUrl} width={84} />
            <Text
              style={{
                fontFamily: Fonts.uiMedium,
                fontSize: 11,
                color: colors.textPrimary,
                marginTop: 4,
              }}
              numberOfLines={2}
            >
              {b.title}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </Section>
  );
}

function Cover({ uri, width = 56 }: { uri: string | null; width?: number }) {
  return (
    <CoverBox
      uri={uri}
      width={width}
      height={width * 1.5}
      style={{ marginRight: width === 56 ? 12 : 0 }}
    />
  );
}
