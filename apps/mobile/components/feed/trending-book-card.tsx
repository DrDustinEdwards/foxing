import type * as W from "@foxing/types";
import { Text, Pressable } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export function TrendingBookCard({
  book,
  onPress,
}: {
  book: W.BookCard;
  onPress: (slug: string) => void;
}) {
  const colors = useColors();
  const { title, author, coverUrl } = book;
  return (
    <Pressable
      onPress={() => onPress(book.slug)}
      accessibilityRole="button"
      accessibilityLabel={`${title} by ${author}`}
      style={{ width: 120 }}
    >
      <CoverBox
        uri={coverUrl}
        width={120}
        height={170}
        imageLabel={`${title} cover`}
        style={{ marginBottom: 6 }}
      />
      <Text
        style={{ fontFamily: Fonts.uiMedium, fontSize: 12, color: colors.textPrimary }}
        numberOfLines={2}
      >
        {title}
      </Text>
      <Text
        style={{ fontFamily: Fonts.ui, fontSize: 10, color: colors.textTertiary, marginTop: 2 }}
        numberOfLines={1}
      >
        {author}
      </Text>
    </Pressable>
  );
}
