import { MONTH_NAMES, usePickClub } from "@foxing/client";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { BackHeader } from "@/components/ui/back-header";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export default function PickClub() {
  const colors = useColors();
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const club = usePickClub(slug);
  const picks = (club.data?.picks ?? []).filter((p) => p.book);

  return (
    <Screen>
      <BackHeader title={club.data?.shortName ?? "Picks"} />
      {club.isPending ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48, gap: 12 }}>
          {club.data?.description ? (
            <Text style={{ fontFamily: Fonts.body, fontSize: 14, color: colors.textSecondary }}>
              {club.data.description}
            </Text>
          ) : null}
          {picks.map((p) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              onPress={() => router.push(`/book/${p.book!.slug}` as never)}
              className="flex-row"
              style={{ gap: 12 }}
            >
              <CoverBox uri={p.book!.coverUrl} width={56} height={82} />
              <View style={{ flex: 1 }}>
                <Text
                  style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.textPrimary }}
                >
                  {p.book!.title}
                </Text>
                <Text style={{ fontFamily: Fonts.body, fontSize: 12, color: colors.textSecondary }}>
                  {p.book!.author}
                </Text>
                {p.pickYear ? (
                  <Text style={{ fontFamily: Fonts.ui, fontSize: 11, color: colors.textTertiary }}>
                    {p.pickMonth ? `${MONTH_NAMES[p.pickMonth - 1]} ` : ""}
                    {p.pickYear}
                  </Text>
                ) : null}
                {p.curatorQuote ? (
                  <Text
                    numberOfLines={3}
                    style={{
                      fontFamily: Fonts.body,
                      fontSize: 12,
                      color: colors.textSecondary,
                      marginTop: 4,
                    }}
                  >
                    “{p.curatorQuote}”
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
