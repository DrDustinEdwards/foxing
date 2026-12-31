import { WRITERS_OPEN } from "@foxing/client/not-open";
import { useLeave } from "@/lib/use-leave";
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
import { CARD } from "@/components/ui/card";
import { Line, Problem } from "@/components/ui/form-parts";
import { Pill } from "@/components/ui/pill";
import { ProfileHeader } from "@/components/profile/profile-header";
import { ReadingCard } from "@/components/profile/reading-card";
import { FollowButton } from "@/components/profile/follow-button";
import { ReportButton } from "@/components/safety/report-button";
import { StatTile } from "@/components/profile/stat-tile";
import { SectionBlock } from "@/components/ui/section-label";
import { personName } from "@foxing/client/read-words";
import { BookRow } from "@/components/book/book-row";

export default function ProfileScreen() {
  const colors = useColors();
  const leave = useLeave();
  const { username } = useLocalSearchParams<{ username: string }>();
  const query = useProfilePage(username ?? "");
  // A profile that is gone or has blocked the reader answers not found, whatever copy is still held.
  const page = isNotFound(query.error) ? undefined : query.data;

  return (
    <Screen>
      <BackHeader title="Profile">
        {page ? (
          <ReportButton
            person={page.profile}
            targetType="profile"
            targetId={page.profile.id}
            onBlocked={leave}
          />
        ) : null}
      </BackHeader>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
        {query.isPending ? (
          <View className="py-12 items-center">
            <ActivityIndicator color={colors.brandUi} />
          </View>
        ) : !page && !isNotFound(query.error) ? (
          <ErrorState query={query} />
        ) : !page ? (
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 14,
              color: colors.textSecondary,
              textAlign: "center",
              paddingVertical: 48,
            }}
          >
            No reader named @{username}.
          </Text>
        ) : page.isPrivate ? (
          <View className="items-center py-8">
            <ProfileHeader profile={page.profile} />
            <View className="flex-row items-center" style={{ gap: 6 }}>
              <Lock color={colors.textSecondary} size={14} />
              <Text style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary }}>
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
  const openBook = (slug: string) => router.push(`/book/${slug}`);

  return (
    <>
      <ProfileHeader profile={profile}>
        {WRITERS_OPEN && page.hasWriterPage ? (
          <Line
            tone="link"
            size={14}
            style={{ paddingTop: 12 }}
            onPress={() => router.push(`/writers/${profile.username}`)}
          >
            Books by {personName(profile)}
          </Line>
        ) : null}
        {page.isOwner ? null : (
          <>
            <View
              className="flex-row flex-wrap items-center justify-center mt-4"
              style={{ gap: 8 }}
            >
              <FollowButton
                userId={profile.id}
                name={personName(profile)}
                isFollowing={page.isFollowing}
              />
              {/* Whether this reader can be written to is said on the messages screen, which never says why not. */}
              <Button
                quiet
                label="Message"
                accessibilityLabel={`Message ${personName(profile)}`}
                onPress={() => router.push(`/messages?to=${profile.id}`)}
              />
              {page.isFollowing ? (
                <Pill
                  label={page.viewerHasAsCloseFriend ? "Close friend" : "Add to close friends"}
                  active={page.viewerHasAsCloseFriend}
                  onPress={() => {
                    if (!closeFriend.pending)
                      closeFriend.fire({ userId: profile.id, on: !page.viewerHasAsCloseFriend });
                  }}
                />
              ) : null}
            </View>
            <Problem error={closeFriend.error} />
          </>
        )}
      </ProfileHeader>

      <View className="flex-row mb-6" style={{ gap: 6 }}>
        {page.booksRead === null ? null : <StatTile value={page.booksRead} label="books" />}
        <StatTile value={page.highlightCount} label="highlights" />
        <StatTile
          value={page.followingCount}
          label="following"
          onPress={page.isOwner ? () => router.push("/follows?tab=following") : undefined}
        />
        <StatTile
          value={page.followerCount}
          label="followers"
          onPress={page.isOwner ? () => router.push("/follows?tab=followers") : undefined}
        />
      </View>

      {page.currentlyReading.length > 0 ? (
        <SectionBlock inset={0} title="Currently reading">
          {page.currentlyReading.map((b) => (
            <ReadingCard key={b.bookId} book={b} onPress={() => openBook(b.slug)} />
          ))}
        </SectionBlock>
      ) : null}

      <BookRow title="Finished" inset={0} books={page.finishedBooks} onOpen={openBook} />

      {page.publicHighlights.length > 0 ? (
        <SectionBlock inset={0} title="Highlights">
          {page.publicHighlights.map((h) => (
            <Pressable
              key={h.id}
              disabled={!h.bookSlug}
              accessibilityRole={h.bookSlug ? "link" : "text"}
              onPress={() => h.bookSlug && openBook(h.bookSlug)}
              className={`${CARD} p-3 mb-2`}
            >
              <Text
                style={{
                  fontFamily: Fonts.bookItalic,
                  fontSize: 13,
                  color: colors.textPrimary,
                  lineHeight: 19,
                }}
                numberOfLines={4}
              >
                “{h.selectedText}”
              </Text>
              {h.bookTitle ? (
                <Text
                  style={{
                    fontFamily: Fonts.ui,
                    fontSize: 12,
                    color: colors.textSecondary,
                    marginTop: 6,
                  }}
                  numberOfLines={1}
                >
                  {h.bookTitle}
                </Text>
              ) : null}
            </Pressable>
          ))}
        </SectionBlock>
      ) : null}

      {page.lists.length > 0 ? (
        <SectionBlock inset={0} title="Lists">
          {page.lists.map((l) => (
            <Pressable
              key={l.id}
              onPress={() => router.push(`/lists/${l.id}`)}
              accessibilityRole="link"
              className={`${CARD} p-3 mb-2`}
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
                    color: colors.textSecondary,
                    marginTop: 2,
                  }}
                  numberOfLines={2}
                >
                  {l.description}
                </Text>
              ) : null}
            </Pressable>
          ))}
        </SectionBlock>
      ) : null}
    </>
  );
}
