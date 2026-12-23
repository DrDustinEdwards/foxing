import type { ProfileBook } from "@foxing/types";
import { Pressable, View } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { CARD } from "@/components/ui/card";
import { Line } from "@/components/ui/form-parts";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Fonts } from "@/constants/fonts";

/** A book someone is reading now, and how far they are. */
export function ReadingCard({
  book,
  onPress,
}: {
  book: Pick<ProfileBook, "title" | "author" | "coverUrl"> & { progressPct: number };
  onPress: () => void;
}) {
  const percent = Math.round(book.progressPct);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={`${book.title} by ${book.author}, ${percent}% read`}
      className={`${CARD} flex-row p-3 mb-2`}
    >
      <CoverBox uri={book.coverUrl} width={56} style={{ marginRight: 12 }} />
      <View style={{ flex: 1, justifyContent: "center", gap: 4 }}>
        <Line tone="strong" size={15} numberOfLines={2} style={{ fontFamily: Fonts.uiMedium }}>
          {book.title}
        </Line>
        <Line tone="dim" size={12} numberOfLines={1}>
          {book.author}
        </Line>
        <ProgressBar ratio={book.progressPct / 100} />
        <Line tone="dim" size={11} style={{ fontFamily: Fonts.mono }}>
          {percent}%
        </Line>
      </View>
    </Pressable>
  );
}
