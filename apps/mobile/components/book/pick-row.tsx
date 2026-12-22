import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** A book in a pick list: cover, title, author, an optional dated line, note and trailing element. */
export function PickRow({
  book,
  date,
  note,
  large,
  trailing,
  onPress,
  onLongPress,
}: {
  book: { title: string; author: string; coverUrl: string | null };
  date?: string;
  note?: string | null;
  large?: boolean;
  trailing?: ReactNode;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      onLongPress={onLongPress}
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
        {trailing}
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

/** A tappable card for one list in an index: a title, optional blurb, a small meta line. */
export function PickCard({
  title,
  body,
  meta,
  onPress,
}: {
  title: string;
  body?: string | null;
  meta: string;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="p-4 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
    >
      <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: colors.textPrimary }}>
        {title}
      </Text>
      {body ? (
        <Text
          numberOfLines={2}
          style={{
            fontFamily: Fonts.body,
            fontSize: 13,
            color: colors.textSecondary,
            marginTop: 4,
          }}
        >
          {body}
        </Text>
      ) : null}
      <Text
        style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textTertiary, marginTop: 6 }}
      >
        {meta}
      </Text>
    </Pressable>
  );
}
