import { MONTH_NAMES, useBotm } from "@foxing/client";
import { useRouter } from "expo-router";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { BackHeader } from "@/components/ui/back-header";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

const monthLabel = (year: number, month: number) =>
  month >= 1 && month <= 12 ? `${MONTH_NAMES[month - 1]} ${year}` : String(year);

export default function BookOfTheMonth() {
  const colors = useColors();
  const router = useRouter();
  const botm = useBotm();
  const entries = (botm.data ?? []).filter((e) => e.book);

  return (
    <Screen>
      <BackHeader title="Book of the Month" />
      {botm.isPending ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
      ) : entries.length === 0 ? (
        <Text
          style={{
            fontFamily: Fonts.body,
            fontSize: 14,
            color: colors.textTertiary,
            textAlign: "center",
            marginTop: 48,
          }}
        >
          {botm.isError ? "Could not load the pick." : "No pick yet."}
        </Text>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48, gap: 12 }}>
          {entries.map((e, i) => (
            <Pressable
              key={e.id}
              accessibilityRole="button"
              onPress={() => router.push(`/book/${e.book!.slug}` as never)}
              className="flex-row p-3 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
              style={{ gap: 12 }}
            >
              <CoverBox
                uri={e.book!.coverUrl}
                width={i === 0 ? 110 : 64}
                height={i === 0 ? 160 : 94}
              />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textTertiary }}>
                  {monthLabel(e.year, e.month)}
                </Text>
                <Text
                  style={{
                    fontFamily: Fonts.displayBold,
                    fontSize: i === 0 ? 20 : 15,
                    color: colors.textPrimary,
                  }}
                >
                  {e.book!.title}
                </Text>
                <Text style={{ fontFamily: Fonts.body, fontSize: 13, color: colors.textSecondary }}>
                  {e.book!.author}
                </Text>
                {i === 0 && e.curatorNote ? (
                  <Text
                    style={{
                      fontFamily: Fonts.body,
                      fontSize: 13,
                      color: colors.textSecondary,
                      marginTop: 8,
                    }}
                  >
                    {e.curatorNote}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </Screen>
  );
}
