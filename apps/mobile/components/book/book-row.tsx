import { Text, Pressable, ScrollView } from "react-native";
import type * as W from "@foxing/types";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { CoverBox } from "@/components/book/cover-box";
import { SectionHeading } from "@/components/book/book-detail-parts";

export function BookRow({
  title,
  books,
  onOpen,
}: {
  title: string;
  books: W.BookCard[];
  onOpen: (slug: string) => void;
}) {
  const colors = useColors();
  if (books.length === 0) return null;
  return (
    <>
      <SectionHeading>{title}</SectionHeading>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}
      >
        {books.map((b) => (
          <Pressable
            key={b.id}
            onPress={() => onOpen(b.slug)}
            accessibilityRole="link"
            accessibilityLabel={`${b.title} by ${b.author}`}
            style={{ width: 100 }}
          >
            <CoverBox uri={b.coverUrl} width={100} height={150} style={{ marginBottom: 6 }} />
            <Text
              style={{ fontFamily: Fonts.uiMedium, fontSize: 11, color: colors.textPrimary }}
              numberOfLines={2}
            >
              {b.title}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </>
  );
}
