import { Pressable, Text, View } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** A book in a pick list: cover, title, author, an optional dated line and note. */
export function PickRow({
  book,
  date,
  note,
  large,
  onPress,
}: {
  book: { title: string; author: string; coverUrl: string | null };
  date?: string;
  note?: string | null;
  large?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="flex-row"
      style={{ gap: 12 }}
    >
      <CoverBox uri={book.coverUrl} width={large ? 110 : 60} height={large ? 160 : 88} />
      <View style={{ flex: 1 }}>
        {date ? (
          <Text style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textTertiary }}>
            {date}
          </Text>
        ) : null}
        <Text
          style={{
            fontFamily: large ? Fonts.displayBold : Fonts.uiMedium,
            fontSize: large ? 20 : 14,
            color: colors.textPrimary,
          }}
        >
          {book.title}
        </Text>
        <Text style={{ fontFamily: Fonts.body, fontSize: 13, color: colors.textSecondary }}>
          {book.author}
        </Text>
        {note ? (
          <Text
            numberOfLines={large ? undefined : 3}
            style={{
              fontFamily: Fonts.body,
              fontSize: 13,
              color: colors.textSecondary,
              marginTop: 6,
            }}
          >
            {note}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
