import type * as W from "@foxing/types";
import { FlatList, Pressable, Text } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { SectionBlock } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** A shelf of covers to swipe along, each opening its book. Nothing when there are none. */
export function BookRow({
  title,
  books,
  width = 110,
  inset,
  onOpen,
}: {
  title: string;
  books: Pick<W.BookCard, "slug" | "title" | "author" | "coverUrl">[];
  /** Of a cover. */
  width?: number;
  /** The page's side margin; 0 inside a page that has its own. */
  inset?: number;
  onOpen: (slug: string) => void;
}) {
  const colors = useColors();
  if (books.length === 0) return null;
  return (
    <SectionBlock title={title} inset={inset}>
      <FlatList
        horizontal
        data={books}
        keyExtractor={(b) => b.slug}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: inset ?? 16, gap: 10 }}
        renderItem={({ item: b }) => (
          <Pressable
            onPress={() => onOpen(b.slug)}
            accessibilityRole="link"
            accessibilityLabel={[b.title, b.author].filter(Boolean).join(" by ")}
            style={{ width }}
          >
            <CoverBox uri={b.coverUrl} width={width} style={{ marginBottom: 6 }} />
            <Text
              style={{ fontFamily: Fonts.uiMedium, fontSize: 12, color: colors.textPrimary }}
              numberOfLines={2}
            >
              {b.title}
            </Text>
            <Text
              style={{ fontFamily: Fonts.ui, fontSize: 11, color: colors.textSecondary }}
              numberOfLines={1}
            >
              {b.author}
            </Text>
          </Pressable>
        )}
      />
    </SectionBlock>
  );
}
