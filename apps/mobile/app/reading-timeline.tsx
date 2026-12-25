import { useDiary, useLibrary } from "@foxing/client";
import type { LibraryEntry } from "@foxing/types";
import { useRouter } from "expo-router";
import { BookOpen } from "phosphor-react-native";
import { ActivityIndicator, Pressable, SectionList, View } from "react-native";
import { RatingStars } from "@/components/book/rating-stars";
import { BackHeader } from "@/components/ui/back-header";
import { CoverBox } from "@/components/book/cover-box";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Heading, Line, ShowMore, dayText } from "@/components/ui/form-parts";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";
import { bookPath } from "@/lib/book-path";

/** The finished books, newest first, by the year they were finished in; the ones with no date come last. */
function byYear(finished: LibraryEntry[]) {
  const years = new Map<string, LibraryEntry[]>();
  for (const e of finished) {
    const year = e.finishedAt ? String(new Date(e.finishedAt).getFullYear()) : "Undated";
    years.set(year, [...(years.get(year) ?? []), e]);
  }
  return Array.from(years, ([title, data]) => ({ title, data }));
}

export default function ReadingTimelineScreen() {
  const colors = useColors();
  const router = useRouter();
  const library = useLibrary("finished", { sort: "finished" });
  const rating = new Map<string, number>();
  // The diary is newest first, so the first rating seen for a book is its latest.
  for (const d of useDiary().data ?? [])
    if (d.ratingHalf && !rating.has(d.bookId)) rating.set(d.bookId, d.ratingHalf);

  return (
    <Screen>
      <BackHeader title="Reading timeline" />
      {library.isPending ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
      ) : !library.data ? (
        <ErrorState query={library} />
      ) : (
        <SectionList
          sections={byYear(library.data.pages.flatMap((page) => page.books))}
          keyExtractor={(e) => e.bookId}
          contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 48 }}
          stickySectionHeadersEnabled={false}
          renderSectionHeader={({ section }) => (
            <Heading size={16} style={{ marginTop: 12, marginBottom: 8 }}>
              {section.title}
            </Heading>
          )}
          ListFooterComponent={<ShowMore list={library} />}
          ListEmptyComponent={
            <EmptyState
              icon={<BookOpen color={colors.textPrimary} size={28} />}
              title="No finished books yet."
            />
          }
          renderItem={({ item: e }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(bookPath({ ...e, id: e.bookId }))}
              className="flex-row items-center p-2 mb-1 rounded-lg"
              style={{ gap: 12, minHeight: 44 }}
            >
              <CoverBox uri={e.coverUrl} width={28} radius={4} iconSize={12} />
              <View style={{ flex: 1 }}>
                <Line tone="strong" numberOfLines={1}>
                  {e.title}
                </Line>
                <Line tone="dim" size={12} numberOfLines={1}>
                  {e.author}
                  {e.finishedAt ? ` · ${dayText(e.finishedAt)}` : ""}
                </Line>
              </View>
              {rating.has(e.bookId) ? <RatingStars ratingHalf={rating.get(e.bookId)!} /> : null}
            </Pressable>
          )}
        />
      )}
    </Screen>
  );
}
