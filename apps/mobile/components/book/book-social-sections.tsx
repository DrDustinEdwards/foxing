import { View, Text } from "react-native";
import type * as W from "@foxing/types";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { ReportButton } from "@/components/safety/report-button";
import { SectionHeading, ExpandableText } from "@/components/book/book-detail-parts";
import { CARD } from "@/components/ui/card";
import { personName } from "@foxing/client/read-words";
import { RatingStars } from "@/components/book/rating-stars";
import { SpoilerGate } from "@/components/ui/spoiler-gate";

export function BookSocialSections({ page }: { page: W.BookPage }) {
  const colors = useColors();
  return (
    <>
      <SectionHeading>Recent reviews</SectionHeading>
      <View style={{ paddingHorizontal: 20 }}>
        {page.reviews.length === 0 ? (
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 12,
              color: colors.textSecondary,
              marginBottom: 12,
            }}
          >
            No public reviews yet.
          </Text>
        ) : (
          page.reviews.map((r) => (
            <View key={r.id} className={`${CARD} p-3 mb-2`}>
              <View className="flex-row items-center" style={{ marginBottom: 4 }}>
                <Text
                  style={{
                    fontFamily: Fonts.uiMedium,
                    fontSize: 12,
                    color: colors.textPrimary,
                  }}
                >
                  {personName(r.author)}
                </Text>
                {r.ratingHalf ? (
                  <View style={{ marginLeft: 8 }}>
                    <RatingStars ratingHalf={r.ratingHalf} size={12} />
                  </View>
                ) : null}
                <View style={{ marginLeft: "auto" }}>
                  <ReportButton person={r.author} targetType="book_review" targetId={r.id} />
                </View>
              </View>
              <SpoilerGate covers={r.containsSpoilers}>
                {r.review ? <ExpandableText text={r.review} /> : null}
              </SpoilerGate>
            </View>
          ))
        )}
      </View>

      {page.popular.length > 0 ? (
        <>
          <SectionHeading>Popular highlights</SectionHeading>
          <View style={{ paddingHorizontal: 20, gap: 8 }}>
            {page.popular.map((h) => {
              return (
                <View key={h.normalizedText} className={`${CARD} p-3`}>
                  <Text
                    style={{
                      fontFamily: Fonts.bookItalic,
                      fontSize: 14,
                      color: colors.textPrimary,
                      lineHeight: 21,
                    }}
                    numberOfLines={4}
                  >
                    “{h.quote}”
                  </Text>
                  <Text
                    style={{
                      fontFamily: Fonts.ui,
                      fontSize: 11,
                      color: colors.textSecondary,
                      marginTop: 6,
                    }}
                  >
                    Highlighted by {h.count} readers
                  </Text>
                </View>
              );
            })}
          </View>
        </>
      ) : null}
    </>
  );
}
