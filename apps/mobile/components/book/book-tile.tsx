import type { ReactNode } from "react";
import { Pressable, Text } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** A book in a two-column grid: its cover, title, and author. `badge` sits on the cover, and `state` says it in words. */
export function BookTile({
  book,
  badge,
  state,
  onPress,
}: {
  book: { title: string; author: string; coverUrl: string | null };
  badge?: ReactNode;
  state?: string;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${book.title} by ${book.author}${state ? `, ${state}` : ""}`}
      onPress={onPress}
      style={{ width: "48%" }}
    >
      <CoverBox uri={book.coverUrl} width="100%" style={{ marginBottom: 6 }} />
      {badge}
      <Text
        style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.textPrimary }}
        numberOfLines={2}
      >
        {book.title}
      </Text>
      <Text
        style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textSecondary }}
        numberOfLines={1}
      >
        {book.author}
      </Text>
    </Pressable>
  );
}
