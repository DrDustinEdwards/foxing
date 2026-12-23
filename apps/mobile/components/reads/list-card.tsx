import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import type { ListRow } from "@/lib/club-words";
import { CARD } from "@/components/ui/card";

/** A read or a book club in a list: its cover, its name, its book and one line of words. Opens the row's own screen. */
export function ListCard({ row }: { row: ListRow }) {
  const colors = useColors();
  const router = useRouter();
  const small = { fontFamily: Fonts.ui, fontSize: 12, color: colors.textTertiary };
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(row.href)}
      className={`${CARD} flex-row p-3 mb-2`}
    >
      <CoverBox uri={row.coverUrl} width={56} height={80} />
      <View style={{ flex: 1, marginLeft: 12, justifyContent: "center" }}>
        <Text
          style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: colors.textPrimary }}
          numberOfLines={2}
        >
          {row.title}
        </Text>
        {row.book ? (
          <Text style={[small, { marginTop: 4 }]} numberOfLines={1}>
            {row.book}
          </Text>
        ) : null}
        {row.about ? (
          <Text
            style={[small, { fontSize: 13, color: colors.textSecondary, marginTop: 6 }]}
            numberOfLines={3}
          >
            {row.about}
          </Text>
        ) : null}
        <Text style={[small, { marginTop: 6 }]}>{row.line}</Text>
      </View>
    </Pressable>
  );
}
