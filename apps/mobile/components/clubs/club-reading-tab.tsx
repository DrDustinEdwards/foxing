import { useUpdateClub } from "@foxing/client";
import type * as W from "@foxing/types";
import { BookOpen } from "phosphor-react-native";
import { useMemo, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { BookSearch } from "@/components/clubs/create-club-steps";
import { MeetingsPollsSection } from "@/components/clubs/meetings-polls-section";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

const PACE_LABELS: Record<string, string> = {
  chill: "Chill, a chapter a week, no pressure.",
  steady: "Steady, two-to-three chapters a week.",
  fast: "Fast, daily reading.",
};

export function ReadingTab({
  page,
  onOpenBook,
}: {
  page: W.ClubPage;
  onOpenBook: (slug: string) => void;
}) {
  const colors = useColors();
  const club = page.club;
  const [now] = useState(() => Date.now());
  const scheduleSorted = useMemo(
    () => [...page.schedule].sort((a, b) => a.unlockDate - b.unlockDate),
    [page.schedule],
  );
  const update = useUpdateClub();
  const [picking, setPicking] = useState(false);
  return (
    <View>
      {club.currentBook ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => club.currentBook && onOpenBook(club.currentBook.slug)}
          className="flex-row p-3 mb-4 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
        >
          <View
            style={{
              width: 72,
              height: 108,
              borderRadius: 6,
              overflow: "hidden",
              backgroundColor: colors.bgSunken,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {club.currentBook.coverUrl ? (
              <Image
                source={{ uri: club.currentBook.coverUrl }}
                style={{ width: "100%", height: "100%" }}
              />
            ) : (
              <BookOpen color={colors.textTertiary} size={22} />
            )}
          </View>
          <View style={{ flex: 1, marginLeft: 12, justifyContent: "center" }}>
            <Text
              style={{ fontFamily: Fonts.uiMedium, fontSize: 16, color: colors.textPrimary }}
              numberOfLines={2}
            >
              {club.currentBook.title}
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
              {club.currentBook.author}
            </Text>
          </View>
        </Pressable>
      ) : (
        <View className="p-4 mb-4 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark">
          <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.textPrimary }}>
            No book selected yet
          </Text>
        </View>
      )}

      {page.isModerator ? (
        <View style={{ marginBottom: 16 }}>
          {picking ? (
            <BookSearch
              onPick={(book) => {
                setPicking(false);
                update.fire({ clubId: club.id, currentBookId: book.id });
              }}
            />
          ) : (
            <Pressable
              accessibilityRole="button"
              disabled={update.pending}
              onPress={() => setPicking(true)}
              className="self-start px-3 py-2 rounded-full border"
              style={{ borderColor: colors.borderInteractive }}
            >
              <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.textPrimary }}>
                {club.currentBook ? "Change book" : "Choose a book"}
              </Text>
            </Pressable>
          )}
        </View>
      ) : null}

      <View className="p-4 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark">
        <Text
          style={{
            fontFamily: Fonts.uiMedium,
            fontSize: 12,
            color: colors.textTertiary,
            textTransform: "uppercase",
            letterSpacing: 0.6,
          }}
        >
          Pace
        </Text>
        <Text
          style={{
            fontFamily: Fonts.uiMedium,
            fontSize: 15,
            color: colors.textPrimary,
            marginTop: 6,
          }}
        >
          {PACE_LABELS[club.readingPace ?? ""] ?? club.readingPace ?? "Set by the club"}
        </Text>
        {club.chaptersPerWeek ? (
          <Text
            style={{
              fontFamily: Fonts.body,
              fontSize: 13,
              color: colors.textSecondary,
              marginTop: 2,
            }}
          >
            {club.chaptersPerWeek} chapter{club.chaptersPerWeek === 1 ? "" : "s"} a week
          </Text>
        ) : null}
      </View>

      <View className="p-4 mt-4 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark">
        <Text
          style={{
            fontFamily: Fonts.uiMedium,
            fontSize: 12,
            color: colors.textTertiary,
            textTransform: "uppercase",
            letterSpacing: 0.6,
          }}
        >
          Reading schedule
        </Text>
        {scheduleSorted.length === 0 ? (
          <Text
            style={{
              fontFamily: Fonts.body,
              fontSize: 13,
              color: colors.textTertiary,
              marginTop: 6,
            }}
          >
            No schedule set yet.
          </Text>
        ) : (
          <View style={{ marginTop: 8 }}>
            {scheduleSorted.map((s) => {
              const ts = s.unlockDate;
              const isToday = new Date(ts).toDateString() === new Date(now).toDateString();
              const status = isToday ? "Today" : ts > now ? "Upcoming" : "Unlocked";
              const statusColor =
                status === "Today"
                  ? colors.brandText
                  : status === "Upcoming"
                    ? colors.textTertiary
                    : colors.info;
              return (
                <View
                  key={s.id}
                  className="flex-row items-center justify-between"
                  style={{ paddingVertical: 8 }}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text
                      style={{
                        fontFamily: Fonts.uiMedium,
                        fontSize: 14,
                        color: colors.textPrimary,
                      }}
                    >
                      {s.chapterName}
                    </Text>
                    <Text
                      style={{
                        fontFamily: Fonts.ui,
                        fontSize: 12,
                        color: colors.textTertiary,
                        marginTop: 2,
                      }}
                    >
                      {new Date(s.unlockDate).toLocaleDateString()}
                    </Text>
                  </View>
                  <Text
                    style={{
                      fontFamily: Fonts.uiMedium,
                      fontSize: 11,
                      color: statusColor,
                    }}
                  >
                    {status}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </View>

      <MeetingsPollsSection page={page} />
    </View>
  );
}
