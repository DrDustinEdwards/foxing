import { Screen } from "@/components/ui/screen";
import { useBookNotes, useBookPage, useMyBook, useSetBookStatus } from "@foxing/client";
import { SHELF_LABELS } from "@foxing/types";
import type * as W from "@foxing/types";
import { useRef, useState } from "react";
import { View, Text, Pressable, ScrollView, ActivityIndicator, Alert, Linking } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { CaretRight } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { queueWrite } from "@/lib/api";
import { haptic } from "@/lib/haptics";
import { useDownloads } from "@/lib/use-downloads";
import { FinishReviewSheet } from "@/components/book/finish-review-sheet";
import { PrimaryCta } from "@/components/book/primary-cta";
import { BottomSheetMenu } from "@/components/book/bottom-sheet-menu";
import { PauseNoteSheet } from "@/components/book/pause-note-sheet";
import { ExpandableText, SectionHeading } from "@/components/book/book-detail-parts";
import { BookHero } from "@/components/book/book-hero";
import { BookLength } from "@/components/book/book-length";
import { SegmentTabs } from "@/components/ui/segment-tabs";
import { BookCommunity } from "@/components/book/book-community";
import { BookSocialSections } from "@/components/book/book-social-sections";
import { ReadTogether } from "@/components/book/read-together";
import { BookReads } from "@/components/book/book-reads";
import { BookRow } from "@/components/book/book-row";
import { BookShareMenu } from "@/components/book/book-share-menu";
import { ErrorScreen } from "@/components/ui/error-state";
import { confirmAct } from "@/components/ui/form-parts";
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
  const annotations = useBookNotes(book?.id ?? "", null);
  const setBookStatus = useSetBookStatus();
  const { downloaded, removeDownloads } = useDownloads();

  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [pauseOpen, setPauseOpen] = useState(false);
  // Celebration flow runs after the sheet closes so two routes do not stack.
  const [finishReviewOpen, setFinishReviewOpen] = useState(false);
  const finishCelebrationRef = useRef<((ratingHalf: number | null) => void) | null>(null);

  function setStatus(status: W.ShelfStatus) {
    if (!book) return;
    const wasFinished = userBook?.status === "finished";
    setBookStatus.fire({ bookId: book.id, status, book });
    if (status !== "finished" || wasFinished) return;
    haptic.success();
    const daysToRead = userBook?.startedAt
      ? Math.max(1, Math.round((Date.now() - userBook.startedAt) / 86_400_000))
      : null;
    const highlightCount = (annotations.data?.mine ?? []).filter(
      (m) => m.type === "highlight",
    ).length;
    const next = page?.nextInSeries ?? null;
    finishCelebrationRef.current = (ratingHalf) => {
      router.push({
        pathname: "/quote-card",
        params: {
          type: "finished",
          bookId: book.id,
          bookTitle: book.title,
          author: book.author,
          coverUrl: book.coverUrl ?? "",
          daysToRead: daysToRead != null ? String(daysToRead) : "",
          highlightCount: String(highlightCount),
          ratingHalf: String(ratingHalf ?? ""),
        },
      });
      if (!next) return;
      setTimeout(() => {
        Alert.alert(
          `Next in ${book.seriesName ?? "the series"}`,
          `${next.title} is up next. Add it to your library?`,
          [
            { text: "Maybe later", style: "cancel" },
            {
              text: "Add to Want to read",
              onPress: () => setBookStatus.fire({ bookId: next.id, status: "want", book: next }),
            },
            { text: "Open", onPress: () => router.push(`/book/${next.slug}`) },
          ],
        );
      }, 600);
    };
    setFinishReviewOpen(true);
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
  // A book in progress is opened by the top button, so Where to read does not offer it again.
  const offerRead = book.readable && userBook?.status !== "reading";
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 80 }}>
        <BookHero book={book} onShare={() => setShareMenuOpen(true)} />

        <View style={{ marginTop: 8, paddingHorizontal: 16 }}>
          {/* Primary CTA */}
          {myBook.isPending ? null : (
            <PrimaryCta
              userBook={userBook}
              readable={book.readable}
              onShelve={() => setStatusMenuOpen(true)}
              onRead={() => {
                if (userBook?.status !== "reading") setStatus("reading");
                router.push(`/reader/${book.id}`);
              }}
            />
          )}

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
          <Text
            accessibilityRole="link"
            onPress={() => router.push(bookTalkPath(book.slug))}
            style={{
              alignSelf: "center",
              paddingVertical: 12,
              fontFamily: Fonts.strong,
              fontSize: 15,
              color: colors.brandText,
            }}
          >
            Talk about this book
          </Text>
        </View>

        <BookLength
          bookId={book.id}
          description={description}
          percent={userBook?.status === "finished" ? 100 : (userBook?.progressPct ?? 0)}
        />

        <ReadTogether bookId={book.id} />
        <BookCommunity book={book} page={page} />

        {/* Where to Read, high up so read/library/buy options come before the AI cards. */}
        {offerRead || page.buys.length > 0 ? <SectionHeading>Where to read</SectionHeading> : null}
        <View style={{ paddingHorizontal: 20, gap: 8 }}>
          {offerRead ? (
            <Pressable
              onPress={() => router.push(`/reader/${book.id}`)}
              accessibilityRole="button"
              accessibilityLabel="Read this book in Foxing"
              className="px-4 py-3 rounded-lg items-center justify-center"
              style={{ minHeight: 44, backgroundColor: colors.fill }}
            >
              <Text style={{ fontFamily: Fonts.uiMedium, color: colors.textPrimary, fontSize: 14 }}>
                Read free in Foxing
              </Text>
            </Pressable>
          ) : null}
          {page.buys.map((b) => (
            <Pressable
              key={b.retailer}
              onPress={() => void Linking.openURL(b.url)}
              accessibilityRole="link"
              accessibilityLabel={b.sponsored ? `${b.label} (affiliate link)` : b.label}
              className="px-4 py-3 rounded-lg bg-bg-surface-light dark:bg-bg-surface-dark items-center justify-center"
              style={{ minHeight: 44 }}
            >
              <Text style={{ fontFamily: Fonts.uiMedium, color: colors.textPrimary, fontSize: 14 }}>
                {b.label}
              </Text>
            </Pressable>
          ))}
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
          { id: "want", label: SHELF_LABELS.want, onPress: () => setStatus("want") },
          { id: "reading", label: SHELF_LABELS.reading, onPress: () => setStatus("reading") },
          ...(book.readable
            ? [
                {
                  id: "now",
                  label: "Start Reading Now",
                  onPress: () => {
                    setStatus("reading");
                    router.push(`/reader/${book.id}`);
                  },
                },
              ]
            : []),
          { id: "finished", label: SHELF_LABELS.finished, onPress: () => setStatus("finished") },
          {
            id: "pause",
            label: "Pause Reading",
            onPress: () => setPauseOpen(true),
          },
          { id: "abandoned", label: SHELF_LABELS.abandoned, onPress: () => setStatus("abandoned") },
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
                    confirmAct({
                      title: "Take this book off your shelves?",
                      body: ["Your place in it goes too. Your highlights and notes stay."],
                      action: "Take off",
                      cancelLabel: "Keep it",
                      destructive: true,
                      perform: () => setBookStatus.fire({ bookId: book.id, status: null }),
                    }),
                },
              ]
            : []),
        ]}
      />

      {finishReviewOpen ? (
        <FinishReviewSheet
          bookId={book.id}
          bookTitle={book.title}
          onClose={(ratingHalf) => {
            setFinishReviewOpen(false);
            finishCelebrationRef.current?.(ratingHalf);
            finishCelebrationRef.current = null;
          }}
        />
      ) : null}

      {pauseOpen ? (
        <PauseNoteSheet
          onClose={() => setPauseOpen(false)}
          onPause={(note) => {
            setPauseOpen(false);
            setStatus("paused");
            if (note)
              void queueWrite({
                resource: "user_book",
                verb: "update",
                payload: { bookId: book.id, pausedNote: note },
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
