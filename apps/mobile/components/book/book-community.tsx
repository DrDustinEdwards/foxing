import { count } from "@foxing/client/read-words";
import { View, Text } from "react-native";
import { Star } from "phosphor-react-native";
import type * as W from "@foxing/types";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { SectionHeading } from "@/components/book/book-detail-parts";

export function BookCommunity({ book, page }: { book: W.BookPage["book"]; page: W.BookPage }) {
  const colors = useColors();
  return (
    <>
      <SectionHeading>Community</SectionHeading>
      <View className="flex-row items-center" style={{ paddingHorizontal: 20, marginBottom: 12 }}>
        {book.rating ? (
          <>
            <Star color={colors.textPrimary} size={18} weight="fill" />
            <Text
              style={{
                fontFamily: Fonts.uiMedium,
                fontSize: 15,
                color: colors.textPrimary,
                marginLeft: 6,
              }}
            >
              {book.rating.toFixed(1)}
            </Text>
          </>
        ) : null}
        <Text
          style={{
            fontFamily: Fonts.ui,
            fontSize: 12,
            color: colors.textSecondary,
            marginLeft: book.rating ? 10 : 0,
          }}
        >
          {book.ratingCount > 0 ? `${count(book.ratingCount, "rating")}, ` : ""}
          {count(page.readerCount, "reader")}
        </Text>
      </View>
    </>
  );
}
