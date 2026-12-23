import {
  useLibrary,
  useRecommendations,
  useRefreshRecommendations,
  useSetBookStatus,
} from "@foxing/client";
import { View, Text, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { shelfLabel } from "@/components/library/library-types";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Line, Problem } from "@/components/ui/form-parts";
import { Screen } from "@/components/ui/screen";
import { BackHeader } from "@/components/ui/back-header";
import { useRouter } from "expo-router";
import { ArrowClockwise } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export default function FindNextBookScreen() {
  const colors = useColors();
  const router = useRouter();
  const recs = useRecommendations();
  const refresh = useRefreshRecommendations();
  const setBookStatus = useSetBookStatus();
  const data = recs.data;
  const shelves = new Map(useLibrary().data?.map((e) => [e.bookId, shelfLabel(e.status)]));

  return (
    <Screen>
      <BackHeader title="Find your next book">
        <Pressable
          onPress={() => refresh.fire()}
          disabled={refresh.pending}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Refresh recommendations"
          className="p-2"
        >
          {refresh.pending ? (
            <ActivityIndicator color={colors.brandUi} />
          ) : (
            <ArrowClockwise color={colors.textPrimary} size={20} />
          )}
        </Pressable>
      </BackHeader>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
        {!data ? (
          recs.isError ? (
            <ErrorState query={recs} />
          ) : (
            <ActivityIndicator color={colors.brandUi} />
          )
        ) : (
          <>
            <Text
              style={{
                fontFamily: Fonts.body,
                fontSize: 14,
                color: colors.textSecondary,
                marginBottom: 14,
              }}
            >
              {data.aiPersonalized
                ? "Picks chosen for your reading, with a reason for each."
                : "Picks drawn from what you read and love, with a reason for each."}
            </Text>
            {!data.isPlus ? (
              <View
                className="p-3 mb-4 rounded-2xl border"
                style={{ borderColor: colors.borderBrand, backgroundColor: colors.bgSelected }}
              >
                <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.brandText }}>
                  Plus tunes these to you with AI-personalized reasons.
                </Text>
              </View>
            ) : null}
            <Problem error={refresh.error ?? setBookStatus.error} />
            {data.recommendations.length === 0 ? (
              <Text style={{ fontFamily: Fonts.body, fontSize: 13, color: colors.textTertiary }}>
                No recommendations yet.
              </Text>
            ) : (
              data.recommendations.map((r) => (
                <View
                  key={r.bookId}
                  className="p-3 mb-3 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
                >
                  <Text
                    style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: colors.textPrimary }}
                  >
                    {r.title}
                  </Text>
                  <Text
                    style={{
                      fontFamily: Fonts.ui,
                      fontSize: 12,
                      color: colors.textTertiary,
                      marginTop: 2,
                    }}
                  >
                    {r.author}
                    {r.publicationYear ? ` · ${r.publicationYear}` : ""}
                  </Text>
                  <Text
                    style={{
                      fontFamily: Fonts.bodyItalic,
                      fontSize: 13,
                      color: colors.textSecondary,
                      marginTop: 8,
                      lineHeight: 19,
                    }}
                  >
                    {r.reason}
                  </Text>
                  <View
                    className="flex-row items-center justify-end"
                    style={{ marginTop: 10, gap: 10 }}
                  >
                    {shelves.has(r.bookId) ? (
                      <Line accessibilityLiveRegion="polite">{`On ${shelves.get(r.bookId)}`}</Line>
                    ) : (
                      <Button
                        quiet
                        label="Add to Want to Read"
                        accessibilityLabel={`Add ${r.title} to Want to Read`}
                        onPress={() =>
                          setBookStatus.fire({
                            bookId: r.bookId,
                            status: "want",
                            book: { ...r, id: r.bookId },
                          })
                        }
                      />
                    )}
                    <Button
                      label="Open"
                      accessibilityLabel={`Open ${r.title}`}
                      onPress={() => router.push(`/book/${r.slug}`)}
                    />
                  </View>
                </View>
              ))
            )}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
