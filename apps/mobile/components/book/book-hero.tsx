// The top of a book's page: the cover beside what it is and how long it takes, and its subjects.
import { useBookChapters } from "@foxing/client";
import { WORDS_PER_MINUTE } from "@foxing/client/read-words";
import { type BookPage, GENRES } from "@foxing/types";
import { useRouter } from "expo-router";
import { ShareNetwork } from "phosphor-react-native";
import { Pressable, ScrollView, Text, View } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { BackHeader } from "@/components/ui/back-header";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { bodyChapters, minutesOf, readingTime } from "@/lib/chapters";

export function BookHero({ book, onShare }: { book: BookPage["book"]; onShare: () => void }) {
  const colors = useColors();
  const router = useRouter();
  const chapters = bodyChapters(useBookChapters(book.id).data);
  const minutes =
    minutesOf(chapters) || (book.wordCount ? Math.round(book.wordCount / WORDS_PER_MINUTE) : 0);
  const long = readingTime(minutes);
  const facts = [
    chapters.length > 1 ? `${chapters.length} chapters` : null,
    minutes ? long.charAt(0).toUpperCase() + long.slice(1) : null,
  ].filter(Boolean);
  const subjects = (book.subjects ?? []).slice(0, 8);
  const byline = { fontFamily: Fonts.strong, fontSize: 17, color: colors.textPrimary };
  return (
    <View>
      <BackHeader>
        <View style={{ flex: 1 }} />
        <Pressable
          onPress={onShare}
          hitSlop={10}
          className="p-2"
          accessibilityRole="button"
          accessibilityLabel="Share book"
        >
          <ShareNetwork color={colors.textPrimary} size={22} />
        </Pressable>
      </BackHeader>
      <View className="flex-row px-4" style={{ gap: 16, alignItems: "flex-start" }}>
        <CoverBox
          uri={book.coverUrl}
          title={book.title}
          imageLabel={`${book.title} book cover`}
          width={140}
          height={210}
        />
        <View style={{ flex: 1, gap: 6 }}>
          {/* A long title in the narrow column beside the cover: smaller, and never taller than the screen. */}
          <Title size={book.title.length > 40 ? 26 : 36} numberOfLines={7}>
            {book.title}
          </Title>
          <Pressable
            accessibilityRole={book.authorSlug ? "link" : undefined}
            disabled={!book.authorSlug}
            onPress={() => router.push(`/author/${book.authorSlug}`)}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={byline}>
              {[book.author, book.publicationYear].filter(Boolean).join(", ")}
            </Text>
          </Pressable>
          {book.seriesName ? (
            <Text style={{ fontFamily: Fonts.ui, fontSize: 14, color: colors.textSecondary }}>
              {book.seriesName}
              {book.seriesOrder ? `, book ${book.seriesOrder}` : ""}
            </Text>
          ) : null}
          {facts.length > 0 ? (
            <Text style={{ fontFamily: Fonts.ui, fontSize: 15, color: colors.textSecondary }}>
              {facts.join(". ")}.
            </Text>
          ) : null}
        </View>
      </View>
      {subjects.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 14, gap: 6 }}
        >
          {subjects.map((s) => (
            <View key={s} className="px-3 py-2 rounded-lg" style={{ backgroundColor: colors.fill }}>
              <Text style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textPrimary }}>
                {GENRES.find((g) => g.slug === s)?.label ?? s.charAt(0).toUpperCase() + s.slice(1)}
              </Text>
            </View>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}
