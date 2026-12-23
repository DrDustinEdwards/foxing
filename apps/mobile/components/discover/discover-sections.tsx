import { useColors } from "@/constants/colors";
import { CoverBox } from "@/components/book/cover-box";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Fonts } from "@/constants/fonts";
import type { BookRef, ReadCard } from "@foxing/types";
import { CaretDown, CaretUp } from "phosphor-react-native";
import { useState } from "react";
import { SectionBlock, SectionLabel } from "@/components/ui/section-label";
import { CARD } from "@/components/ui/card";
import { Pill } from "@/components/ui/pill";

type Chip = { slug: string; label: string };

export function ChipRow({
  title,
  chips,
  onPress,
}: {
  title: string;
  chips: readonly Chip[];
  onPress: (chip: Chip) => void;
}) {
  return (
    <SectionBlock title={title}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 16, gap: 6 }}
      >
        {chips.map((c) => (
          <Pill key={c.slug} label={c.label} onPress={() => onPress(c)} />
        ))}
      </ScrollView>
    </SectionBlock>
  );
}

export function ReadMiniCard({ read, onPress }: { read: ReadCard; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={`${CARD} p-3`}
      style={{ width: 200 }}
    >
      <Text
        style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.textPrimary }}
        numberOfLines={2}
      >
        {read.title}
      </Text>
      {read.book ? (
        <Text
          style={{ fontFamily: Fonts.ui, fontSize: 11, color: colors.textTertiary, marginTop: 4 }}
          numberOfLines={1}
        >
          Reading {read.book.title}
        </Text>
      ) : null}
      <View className="flex-row items-center justify-between" style={{ marginTop: 8 }}>
        <Text style={{ fontFamily: Fonts.mono, fontSize: 11, color: colors.textTertiary }}>
          {read.seatsTaken} reader{read.seatsTaken === 1 ? "" : "s"}
        </Text>
        <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 11, color: colors.brandText }}>
          Open →
        </Text>
      </View>
    </Pressable>
  );
}

export function TodaysPickHero({
  book,
  onOpen,
}: {
  book: Pick<BookRef, "title" | "author" | "coverUrl">;
  onOpen: () => void;
}) {
  const colors = useColors();
  return (
    <View style={{ marginTop: 18, marginBottom: 4 }}>
      <SectionLabel style={{ marginBottom: 10, paddingHorizontal: 16 }}>Today's pick</SectionLabel>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`Today's pick: ${book.title} by ${book.author}`}
        className={`${CARD} mx-4 flex-row`}
        style={{ padding: 14, gap: 14 }}
      >
        <CoverBox uri={book.coverUrl} width={90} height={130} />
        <View style={{ flex: 1, justifyContent: "space-between" }}>
          <View>
            <Text
              style={{ fontFamily: Fonts.displayBold, fontSize: 17, color: colors.textPrimary }}
              numberOfLines={2}
            >
              {book.title}
            </Text>
            <Text
              style={{
                fontFamily: Fonts.ui,
                fontSize: 12,
                color: colors.textTertiary,
                marginTop: 2,
              }}
              numberOfLines={1}
            >
              {book.author}
            </Text>
          </View>
          <View
            className="self-start px-3 py-1 rounded-full"
            style={{ backgroundColor: colors.brandUi, marginTop: 12 }}
          >
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 12, color: colors.textOnBrand }}>
              See the book
            </Text>
          </View>
        </View>
      </Pressable>
    </View>
  );
}

export function BrowseBy({
  eras,
  lengths,
  onPick,
}: {
  eras: readonly Chip[];
  lengths: readonly Chip[];
  onPick: (type: "era" | "length", chip: Chip) => void;
}) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ marginTop: 18 }}>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={open ? "Hide browse-by categories" : "Show browse-by categories"}
        accessibilityState={{ expanded: open }}
        className={`${CARD} flex-row items-center mx-4 px-4 py-3`}
      >
        <Text
          style={{
            fontFamily: Fonts.uiMedium,
            fontSize: 13,
            color: colors.textPrimary,
            flex: 1,
          }}
        >
          Browse by
        </Text>
        {open ? (
          <CaretUp color={colors.textTertiary} size={14} />
        ) : (
          <CaretDown color={colors.textTertiary} size={14} />
        )}
      </Pressable>
      {open ? (
        <View style={{ marginTop: 8 }}>
          <ChipRow title="Era" chips={eras} onPress={(c) => onPick("era", c)} />
          <ChipRow title="Length" chips={lengths} onPress={(c) => onPick("length", c)} />
        </View>
      ) : null}
    </View>
  );
}
