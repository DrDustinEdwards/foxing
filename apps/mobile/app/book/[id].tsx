import { Screen } from "@/components/ui/screen";
import {
  useBookPage,
  useMyBook,
  useSetBookStatus,
  useShelves,
  useToggleShelfBook,
} from "@foxing/client";
import { SHELF_LABELS } from "@foxing/types";
import type * as W from "@foxing/types";
import { useState } from "react";
import { View, Text, Pressable, ScrollView, ActivityIndicator, Linking } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { CaretRight } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { api, queueWrite } from "@/lib/api";
import { webUrlOrNull } from "@/lib/web-url";
import { useDownloads } from "@/lib/use-downloads";
import { useFinishBook } from "@/components/book/use-finish-book";
import { PrimaryCta } from "@/components/book/primary-cta";
import { BottomSheetMenu } from "@/components/book/bottom-sheet-menu";
import { PauseNoteSheet } from "@/components/book/pause-note-sheet";
import { ExpandableText, SectionHeading } from "@/components/book/book-detail-parts";
import { BookHero } from "@/components/book/book-hero";
import { BookLength } from "@/components/book/book-length";
import { HandProgress } from "@/components/book/hand-progress";
import { SegmentTabs } from "@/components/ui/segment-tabs";
import { BookCommunity } from "@/components/book/book-community";
import { BookSocialSections } from "@/components/book/book-social-sections";
import { ReadTogether } from "@/components/book/read-together";
import { BookReads } from "@/components/book/book-reads";
import { BookRow } from "@/components/book/book-row";
import { BookShareMenu } from "@/components/book/book-share-menu";
import { ErrorScreen } from "@/components/ui/error-state";
import { Button } from "@/components/ui/button";
import { Problem } from "@/components/ui/form-parts";
import { confirmTakeOff } from "@/components/library/bulk-actions";
import { bookTalkPath } from "@/lib/forum-words";

export default function BookDetail() {
  const colors = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const pageQuery = useBookPage(id ?? "");
  const page = pageQuery.data;
  const book = page?.book ?? null;
  const myBook = useMyBook(book?.id ?? "", undefined, !!book);
  const userBook = myBook.data ?? null;
  const shelves = useShelves().data ?? [];
  const toggleShelfBook = useToggleShelfBook();
  const setBookStatus = useSetBookStatus();
  const { downloaded, removeDownloads } = useDownloads();

  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [pauseOpen, setPauseOpen] = useState(false);

  const { finish, sheet } = useFinishBook(book, {
    next: page?.nextInSeries,
  });

  function setStatus(status: W.ShelfStatus) {
    if (!book) return;
    if (status === "finished" && userBook?.status !== "finished") void finish();
    else setBookStatus.fire({ bookId: book.id, status, book });
  }

  if (pageQuery.isPending) {
    return (
      <Screen className="items-center justify-center">
        <ActivityIndicator color={colors.brandUi} />
      </Screen>
    );
  }
  if (!book || !page)
    return <ErrorScreen query={pageQuery} notFound="We couldn't find that book." />;

  const description = page.ai.description ?? book.description;
  // A book on a shelf is opened by the top button, so Where to read does not offer it again.
  const offerRead = book.readable && !userBook?.status;
  // Only a web address is opened: a link is never trusted to name another scheme.
  const buys = page.buys.flatMap((b) => {
    const url = webUrlOrNull(b.url);
    return url ? [{ ...b, url }] : [];
  });
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 80 }}>
        <BookHero book={book} onShare={() => setShareMenuOpen(true)} />

        <View style={{ marginTop: 8, paddingHorizontal: 16 }}>
          {/* Primary CTA and shelves: nothing to press until it is known where the book stands. */}
          {myBook.isPending ? null : (
            <>
              <PrimaryCta
                userBook={userBook}
                readable={book.readable}
                onShelve={() => setStatusMenuOpen(true)}
                onRead={() => {
                  if (userBook?.status !== "reading") setStatus("reading");
                  router.push(`/reader/${book.id}`);
                }}
              />

              <View className="mt-2">
                <SegmentTabs<W.ShelfStatus | "none">
                  track
                  tabs={[
                    { key: "want", label: SHELF_LABELS.want },
                    { key: "reading", label: SHELF_LABELS.reading },
                    { key: "finished", label: SHELF_LABELS.finished },
                  ]}
                  active={userBook?.status ?? "none"}
                  onChange={(key) => key !== "none" && setStatus(key)}
                />
              </View>
            </>
          )}
          <Problem error={setBookStatus.error ?? toggleShelfBook.error} />
          {book.community && userBook?.status ? (
            <HandProgress bookId={book.id} mine={userBook} pageCount={book.pageCount} />
          ) : null}
          <View className="flex-row flex-wrap mt-2" style={{ gap: 8 }}>
            {/* Without the book's text the button on top says this already. */}
            {userBook?.status && book.readable ? (
              <Button quiet grow label="Change shelf" onPress={() => setStatusMenuOpen(true)} />
            ) : null}
            <Button
              quiet
              grow
              label="Talk about this book"
              onPress={() => router.push(bookTalkPath(book.slug))}
            />
          </View>
        </View>

        <BookLength
          bookId={book.id}
          description={description}
          percent={userBook?.status === "finished" ? 100 : (userBook?.progressPct ?? 0)}
        />

        <ReadTogether bookId={book.id} />
        <BookCommunity book={book} page={page} />

        {/* Where to Read, high up so read/library/buy options come before the AI cards. */}
        {offerRead || buys.length > 0 ? <SectionHeading>Where to read</SectionHeading> : null}
        <View style={{ paddingHorizontal: 20, gap: 8 }}>
          {offerRead ? (
            <Button
              quiet
              wide
              label="Read in Foxing"
              onPress={() => router.push(`/reader/${book.id}`)}
            />
          ) : null}
          {buys.map(({ retailer, sponsored, url, ...b }) => {
            // The website's words for the same link.
            const label = retailer === "library" ? b.label : `Buy at ${b.label}`;
            // Said where it is read, not only to a screen reader.
            return (
              <Button
                key={retailer}
                quiet
                wide
                label={sponsored ? `${label} (affiliate link)` : label}
                link
                onPress={() => {
                  if (retailer !== "library") api.post(`/buy-clicks/${retailer}`).catch(() => {});
                  void Linking.openURL(url);
                }}
              />
            );
          })}
        </View>

        {page.ai.authorBio ? (
          <>
            <SectionHeading>About {book.author || "the author"}</SectionHeading>
            <View style={{ paddingHorizontal: 20 }}>
              <ExpandableText text={page.ai.authorBio} />
            </View>
          </>
        ) : null}

        {page.ai.readingOrder ? (
          <>
            <SectionHeading>Reading order</SectionHeading>
            <View style={{ paddingHorizontal: 20 }}>
              <ExpandableText text={page.ai.readingOrder} />
            </View>
          </>
        ) : null}

        {page.awards.length > 0 ? (
          <>
            <SectionHeading>Awards</SectionHeading>
            <View style={{ paddingHorizontal: 20, gap: 4 }}>
              {page.awards.map((a) => (
                <Text
                  key={`${a.awardSlug}:${a.year}:${a.distinction}`}
                  style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary }}
                >
                  {a.awardName}
                  {a.year ? ` ${a.year}` : ""}
                  {a.distinction && a.distinction !== "winner" ? `, ${a.distinction}` : ""}
                </Text>
              ))}
            </View>
          </>
        ) : null}

        <BookSocialSections page={page} />

        {/* Similar books. */}
        {page.ai.similarBooks ? (
          <>
            <SectionHeading>If you like this</SectionHeading>
            <View style={{ paddingHorizontal: 20 }}>
              <ExpandableText text={page.ai.similarBooks} />
            </View>
          </>
        ) : null}

        <BookRow
          title="More like this"
          books={page.related}
          onOpen={(slug) => router.push(`/book/${slug}`)}
        />
        {page.nextInSeries ? (
          <BookRow
            title={`Next in ${book.seriesName ?? "the series"}`}
            books={[page.nextInSeries]}
            onOpen={(slug) => router.push(`/book/${slug}`)}
          />
        ) : null}

        {/* Author section */}
        {page.moreByAuthor.length > 0 ? (
          <>
            <BookRow
              title={`More by ${book.author || "this author"}`}
              books={page.moreByAuthor}
              onOpen={(slug) => router.push(`/book/${slug}`)}
            />
            {book.authorSlug ? (
              <View style={{ paddingHorizontal: 20, marginTop: 10 }}>
                <Pressable
                  accessibilityRole="link"
                  onPress={() => router.push(`/author/${book.authorSlug}`)}
                  hitSlop={15}
                  className="flex-row items-center"
                >
                  <Text
                    style={{ fontFamily: Fonts.uiMedium, color: colors.brandText, fontSize: 13 }}
                  >
                    View author page
                  </Text>
                  <CaretRight color={colors.brandText} size={14} />
                </Pressable>
              </View>
            ) : null}
          </>
        ) : null}

        <BookReads reads={page.reads} />
      </ScrollView>

      {/* Add to Library status menu */}
      <BottomSheetMenu
        visible={statusMenuOpen}
        title={userBook?.status ? "Change shelf" : "Add to library"}
        onClose={() => setStatusMenuOpen(false)}
        items={[
          // On a shelf already, the tabs move it between these.
          ...(userBook?.status
            ? []
            : (["want", "reading", "finished"] as const).map((status) => ({
                id: status as string,
                label: SHELF_LABELS[status],
                onPress: () => setStatus(status),
              }))),
          ...(userBook?.status === "reading"
            ? [{ id: "pause", label: "Pause reading", onPress: () => setPauseOpen(true) }]
            : []),
          ...(userBook?.status === "abandoned"
            ? []
            : [
                {
                  id: "abandoned",
                  label: SHELF_LABELS.abandoned,
                  onPress: () => setStatus("abandoned"),
                },
              ]),
          ...shelves.map((s) => {
            const on = !!userBook?.shelfIds.includes(s.id);
            return {
              id: s.id,
              label: on ? `Take off ${s.name}` : `Add to ${s.name}`,
              onPress: () => toggleShelfBook.fire({ shelfId: s.id, bookId: book.id, on: !on }),
            };
          }),
          ...(downloaded.has(book.id)
            ? [
                {
                  id: "remove-download",
                  label: "Remove download",
                  onPress: () => removeDownloads([book.id]),
                },
              ]
            : []),
          ...(userBook?.status
            ? [
                {
                  id: "remove",
                  label: "Take off my shelves",
                  onPress: () =>
                    confirmTakeOff("this book", () =>
                      setBookStatus.fire({ bookId: book.id, status: null }),
                    ),
                },
              ]
            : []),
        ]}
      />

      {sheet}

      {pauseOpen ? (
        <PauseNoteSheet
          onClose={() => setPauseOpen(false)}
          onPause={(note) => {
            setPauseOpen(false);
            setStatus("paused");
            // Sent empty too, or an earlier pause's note would stand.
            void queueWrite({
              resource: "user_book",
              verb: "update",
              payload: { bookId: book.id, pausedNote: note || null },
            });
          }}
        />
      ) : null}

      <BookShareMenu
        book={book}
        progressPct={userBook?.progressPct ?? 0}
        visible={shareMenuOpen}
        onClose={() => setShareMenuOpen(false)}
      />
    </Screen>
  );
}
