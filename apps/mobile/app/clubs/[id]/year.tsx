import { keys } from "@foxing/client";
import { useClubYear } from "@foxing/client/book-clubs";
import { likedLine, yearLine } from "@foxing/client/talk-words";
import { type Href, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Heading, Line } from "@/components/ui/form-parts";
import { ReadFrame } from "@/components/reads/read-frame";
import { Button } from "@/components/ui/button";

/** A book club's year: what it read, how much it met and talked, and what stood out. Nobody is ranked. */
export default function ClubYearScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [thisYear] = useState(() => new Date().getUTCFullYear());
  const [year, setYear] = useState(thisYear);
  const open = (path: Href) => () => router.push(path);

  return (
    <ReadFrame
      query={useClubYear(id, year)}
      notFound="We couldn't find that book club."
      title={(page) => `${page.club.name} in ${page.year}`}
      refresh={[keys.readPages]}
    >
      {(page) => {
        const { books, bestQuote: quote, mostArgued, longestThread } = page;
        return (
          <View style={{ gap: 24 }}>
            <Line size={14}>{yearLine(page)}</Line>
            {books.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Heading>What we read</Heading>
                {books.map(({ read, book, finished }) => (
                  <View key={book.id} style={{ paddingVertical: 4 }}>
                    <Line size={15}>
                      <Line size={15} tone="link" onPress={open(`/reads/${read.id}`)}>
                        {book.title}
                      </Line>
                      {book.author ? ` by ${book.author}` : ""}
                      {finished ? "" : " (still reading)"}
                    </Line>
                    <Line
                      tone="link"
                      style={{ paddingVertical: 6 }}
                      onPress={open(`/reads/${read.id}/keepsake`)}
                    >
                      Our copy
                    </Line>
                  </View>
                ))}
              </View>
            ) : null}
            {quote ? (
              <View style={{ gap: 6 }}>
                <Heading>The line we liked most</Heading>
                {quote.hidden ? (
                  <Line size={14}>
                    It is in a chapter you have not finished yet. It will be here when you have.
                  </Line>
                ) : (
                  <>
                    <Line size={15} tone="strong">
                      {quote.quote}
                    </Line>
                    <Line tone="dim">{likedLine(quote)}</Line>
                  </>
                )}
              </View>
            ) : null}
            {mostArgued ? (
              <View style={{ gap: 6 }}>
                <Heading>The chapter we talked about most</Heading>
                <Line
                  size={14}
                  tone="link"
                  onPress={open(`/reads/${mostArgued.readId}/chapters/${mostArgued.chapterId}`)}
                >
                  {mostArgued.chapterTitle}
                  {mostArgued.bookTitle ? ` of ${mostArgued.bookTitle}` : ""}
                </Line>
              </View>
            ) : null}
            {longestThread ? (
              <View style={{ gap: 6 }}>
                <Heading>Our longest thread</Heading>
                <Line size={14} tone="link" onPress={open(`/reads/thread/${longestThread.id}`)}>
                  {longestThread.title}
                </Line>
              </View>
            ) : null}
            <View className="flex-row" style={{ gap: 10 }}>
              {year > page.firstYear ? (
                <Button label={String(year - 1)} quiet onPress={() => setYear(year - 1)} />
              ) : null}
              {year < thisYear ? (
                <Button label={String(year + 1)} quiet onPress={() => setYear(year + 1)} />
              ) : null}
            </View>
          </View>
        );
      }}
    </ReadFrame>
  );
}
