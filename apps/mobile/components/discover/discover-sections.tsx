import { useColors } from "@/constants/colors";
import { CoverBox } from "@/components/book/cover-box";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Fonts } from "@/constants/fonts";
import type { BookRef, ReadCard } from "@foxing/types";
import { CaretDown, CaretUp } from "phosphor-react-native";
import { useState } from "react";
import { SectionBlock } from "@/components/ui/section-label";
import { Title } from "@/components/ui/title";
import { count } from "@foxing/client/read-words";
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

/** A read that takes readers, as a dark block: its cover, when it starts, and how many are in. */
export function ClubBlock({
  read,
  price,
  onPress,
}: {
  read: ReadCard;
  price: string | null;
  onPress: () => void;
}) {
  const colors = useColors();
  const starts =
    read.state === "open" && read.opensOn
      ? `Starts ${new Date(read.opensOn).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })}`
      : "Reading now";
  const action = price === "Free" ? "Join free" : "See the club";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${read.title}. ${starts}. ${count(read.seatsTaken, "reader")}. ${action}`}
      onPress={onPress}
      className="flex-row rounded-lg overflow-hidden mx-4 mb-3"
      style={{ backgroundColor: colors.blockDark }}
    >
      <CoverBox uri={read.coverUrl ?? read.book?.coverUrl} width={124} radius={0} />
      <View style={{ flex: 1, padding: 16, gap: 6, justifyContent: "center" }}>
        <Title size={32} color={colors.textOnDark} accessibilityRole="text" numberOfLines={4}>
          {read.title}
        </Title>
        <Text style={{ fontFamily: Fonts.ui, fontSize: 16, color: colors.textOnDark }}>
          {starts}
          {"\n"}
          {count(read.seatsTaken, "reader")}
        </Text>
        <View
          className="self-start rounded-lg px-5 justify-center"
          style={{ minHeight: 48, marginTop: 6, backgroundColor: "#FFFFFF" }}
        >
          <Text style={{ fontFamily: Fonts.strong, fontSize: 16, color: colors.blockDark }}>
            {action}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

export function TodaysPickHero({
  book,
  free,
  onOpen,
}: {
  book: Pick<BookRef, "title" | "author" | "coverUrl"> & {
    publicationYear: number | null;
    yearLabel: string | null;
  };
  /** Foxing has its text. */
  free: boolean;
  onOpen: () => void;
}) {
  const colors = useColors();
  const facts = [book.yearLabel ?? book.publicationYear, free ? "Free" : null]
    .filter(Boolean)
    .join(". ");
  return (
    <SectionBlock title="Today's pick">
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`Today's pick: ${[book.title, book.author].filter(Boolean).join(" by ")}`}
        className={`${CARD} mx-4 flex-row`}
        style={{ padding: 14, gap: 14 }}
      >
        <CoverBox uri={book.coverUrl} width={100} />
        <View style={{ flex: 1, justifyContent: "center", gap: 4 }}>
          <Text
            style={{ fontFamily: Fonts.heavy, fontSize: 20, color: colors.textPrimary }}
            numberOfLines={3}
          >
            {book.title}
          </Text>
          <Text
            style={{ fontFamily: Fonts.ui, fontSize: 15, color: colors.textSecondary }}
            numberOfLines={2}
          >
            {book.author}
          </Text>
          {facts ? (
            <Text style={{ fontFamily: Fonts.ui, fontSize: 14, color: colors.textSecondary }}>
              {facts}
            </Text>
          ) : null}
        </View>
      </Pressable>
    </SectionBlock>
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
        accessibilityLabel={open ? "Hide eras and lengths" : "Show eras and lengths"}
        accessibilityState={{ expanded: open }}
        className={`${CARD} flex-row items-center mx-4 px-4`}
        style={{ minHeight: 56 }}
      >
        <Text
          style={{
            fontFamily: Fonts.strong,
            fontSize: 16,
            color: colors.textPrimary,
            flex: 1,
          }}
        >
          By era or length
        </Text>
        {open ? (
          <CaretUp color={colors.textSecondary} size={14} />
        ) : (
          <CaretDown color={colors.textSecondary} size={14} />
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
