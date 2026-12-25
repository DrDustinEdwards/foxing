import { View, Text, Pressable } from "react-native";
import { useRouter } from "expo-router";
import type * as W from "@foxing/types";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { SectionHeading } from "@/components/book/book-detail-parts";
import { useJoinable } from "@/lib/store";
import { CARD } from "@/components/ui/card";
import { count } from "@foxing/client/read-words";

export function BookReads({ reads: all }: { reads: W.ReadCard[] }) {
  const colors = useColors();
  const router = useRouter();
  const reads = useJoinable(all);
  if (reads.length === 0) return null;
  return (
    <>
      <SectionHeading>Reads of this book</SectionHeading>
      <View style={{ paddingHorizontal: 20, gap: 8 }}>
        {reads.map((c) => (
          <Pressable
            accessibilityRole="button"
            key={c.id}
            onPress={() => router.push(`/reads/${c.id}`)}
            className={`${CARD} flex-row items-center p-3`}
          >
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  fontFamily: Fonts.uiMedium,
                  fontSize: 14,
                  color: colors.textPrimary,
                }}
                numberOfLines={1}
              >
                {c.title}
              </Text>
              <Text
                style={{
                  fontFamily: Fonts.ui,
                  fontSize: 12,
                  color: colors.textSecondary,
                  marginTop: 2,
                }}
              >
                {count(c.seatsTaken, "reader")}
              </Text>
            </View>
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 12, color: colors.brandText }}>
              Open
            </Text>
          </Pressable>
        ))}
      </View>
    </>
  );
}
