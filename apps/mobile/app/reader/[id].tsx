import * as Sentry from "@sentry/react-native";
import { useCallback, useRef, useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ReaderTopBar } from "@/components/reader/reader-top-bar";
import { ReaderBottomBar } from "@/components/reader/reader-bottom-bar";
import {
  ReaderLoadOverlays,
  ReaderMissingBook,
  ReaderPending,
} from "@/components/reader/reader-load-overlays";
import { useOpenReaderBook } from "@/components/reader/use-open-reader-book";
import { ReaderAiSheets } from "@/components/reader/reader-ai-sheets";
import { GoToSheet } from "@/components/reader/go-to-sheet";
import { HighlightsSheet } from "@/components/reader/highlights-sheet";
import { SleepTimerSheet } from "@/components/reader/sleep-timer-sheet";
import { TtsBar } from "@/components/reader/tts-bar";
import { useSleepTimer } from "@/components/reader/use-sleep-timer";
import { usePositionHistory } from "@/components/reader/use-position-history";
import { useReadingProgress } from "@/components/reader/use-reading-progress";
import { useReaderBookmarks } from "@/components/reader/use-reader-bookmarks";
import { useReaderPrefs } from "@/components/reader/use-reader-prefs";
import { useReaderChrome } from "@/components/reader/use-reader-chrome";
import { useReaderChapter } from "@/components/reader/use-reader-chapter";
import { useReaderPill } from "@/components/reader/use-reader-pill";
import { useReaderLayerSync } from "@/components/reader/use-reader-layer-sync";
import { useColors } from "@/constants/colors";
import type { ChapterText, ReaderRef } from "@/components/reader/reader-types";
import { ReadiumReader } from "@/components/reader/readium-reader";
import { PassageCommentSheet } from "@/components/reader/passage-comment-sheet";
import { TypographySheet } from "@/components/reader/typography-sheet";
import {
  type CompanionTool,
  MenuSheet,
  type MenuAction,
  type MenuView,
} from "@/components/reader/menu-sheet";
import { ClubPanelSheet } from "@/components/reader/club-panel-sheet";
import { UpgradeSheet } from "@/components/reader/upgrade-sheet";
import { FloatingPill } from "@/components/reader/floating-pill";
import { bookFileKey } from "@/lib/book-file";
import { readFor } from "@/lib/chapter-start";
import { authClient } from "@/lib/api";
import { clearHistory } from "@/lib/position-history";
import { useLeave } from "@/lib/use-leave";
import { useReaderWrites } from "@/lib/reader-data";
import { useBookNotes, useMe, useMyBook, useReadLive, useReaderPage } from "@foxing/client";
import { encodeLocator } from "@/components/reader/readium-helpers";
import { BookmarkSheet, ReaderToast } from "@/components/reader/reader-overlays";
import {
  CANVAS_PALETTE,
  hexToRgba,
  prefsToSettings,
} from "@/components/reader/reader-screen-helpers";

export default function Reader() {
  const colors = useColors();
  // `chapter` or `at` (a locator) is where the page that sent the reader here wants the book opened, and `read` whose notes show.
  const {
    id,
    chapter,
    at,
    read: askedRead,
  } = useLocalSearchParams<{ id: string; chapter?: string; at?: string; read?: string }>();
  const router = useRouter();
  const leave = useLeave();
  const isTablet = useWindowDimensions().width >= 768;
  const readerRef = useRef<ReaderRef>(null);
  const goTo = useCallback((spot: string) => readerRef.current?.goTo(spot), []);

  const readerPage = useReaderPage(id ?? "");
  const book = readerPage.data?.book ?? null;
  const session = authClient.useSession();
  const userId = session.data?.user.id ?? null;
  const me = useMe(undefined, !!userId);
  const myBook = useMyBook(book?.id ?? "", undefined, !!userId && !!book);
  // The read the reader holds a seat in for this book. Every reader of the layers below asks with it.
  const read = readFor(readerPage.data?.shareableClubs, askedRead);
  const readId = read?.id ?? null;
  const layers = useBookNotes(book?.id ?? "", readId).data;
  const writes = useReaderWrites(book?.id ?? null);
  const [readerState, setReaderState] = useState<"loading" | "ready" | "error">("loading");
  const [readerError, setReaderError] = useState<string | null>(null);
  const { chrome, toggleChrome, barTouches } = useReaderChrome(readerState === "ready");

  const { prefs, prefsLoaded, changePrefs } = useReaderPrefs(session.isPending, readerRef);
  // Unknown tier (still loading) does not block; the server is the authoritative gate.
  const locked = me.data?.profile?.subscriptionTier === "free";
  const [upgradeFeature, setUpgradeFeature] = useState<string | null>(null);

  const [place, setPlace] = useState({ href: "", title: "" });
  const [sheet, setSheet] = useState<"menu" | "settings" | "go-to" | "highlights" | "club" | null>(
    null,
  );
  const closeSheet = () => setSheet(null);
  const [menuView, setMenuView] = useState<MenuView>("secondary");
  const [companionTool, setCompanionTool] = useState<CompanionTool | null>(null);
  // The chapter being read aloud, while Listen is open.
  const [listening, setListening] = useState<ChapterText | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const { positionHistoryRef, swipeHandlers, recordPosition } = usePositionHistory(book, readerRef);
  const { currentSpot, progress, setProgress, saveProgress, onPlace, onSettle } =
    useReadingProgress({
      writes,
      recordPosition: (spot, percentage) => recordPosition(spot, place.title || null, percentage),
    });
  const initialSpot = useOpenReaderBook({
    readerPage,
    myBook,
    userId,
    writes,
    setProgress,
    chapterId: chapter,
    at,
    goTo,
  });
  const {
    selection,
    isWord,
    dismissPill,
    showWordPill,
    showPassagePill,
    pill,
    wordSheet,
    setWordSheet,
    passageSheet,
    setPassageSheet,
    commentSheet,
    setCommentSheet,
    chatSeed,
    setChatSeed,
    translateText,
    setTranslateText,
  } = useReaderPill({ writes, readerRef, readId });
  const { isCurrentBookmarked, suggestedName, closePrompt, saveBookmark, onBookmarkTap } =
    useReaderBookmarks({
      book,
      readId,
      writes,
      currentSpot,
      chapterTitle: place.title,
      progress,
      setToast,
    });
  const stopListening = useCallback(() => setListening(null), []);
  const {
    sleepSheetOpen,
    setSleepSheetOpen,
    sleepTimer,
    sleepRemainingMs,
    expireSleepTimer,
    onPickSleepOption,
  } = useSleepTimer({ saveProgress, stopListening, setToast });

  const live = useReadLive(readId);

  useReaderLayerSync({
    readerRef,
    ready: readerState === "ready",
    layers,
    readId,
    popularEnabled: prefs.popularHighlightsEnabled,
  });

  async function listen() {
    const chapterText = await readerRef.current?.getChapterText().catch((e: unknown) => {
      Sentry.captureException(e);
    });
    if (chapterText?.text) setListening(chapterText);
    else setToast("Couldn't load this chapter's text for Listen.");
  }

  function handleMenuAction(action: MenuAction) {
    if (!book) return;
    switch (action) {
      case "ask-chat":
        setChatSeed("");
        break;
      case "story_so_far":
      case "character_map":
        setCompanionTool(action);
        break;
      case "highlights":
        setSheet("highlights");
        break;
      case "vocabulary":
        router.push(`/vocabulary?bookId=${book.id}`);
        break;
      case "quote-card":
        router.push({
          pathname: "/quote-card",
          params: {
            bookId: book.id,
            bookSlug: book.slug,
            bookTitle: book.title,
            author: book.author,
          },
        });
        break;
      case "club":
        if (read) router.push(`/reads/${read.id}`);
        break;
      case "listen":
        void listen();
        break;
      case "sleep-timer":
        setSleepSheetOpen(true);
        break;
    }
  }

  const chapterNow = useReaderChapter(id ?? "", book?.id ?? "", readId, place, currentSpot);

  if (readerPage.isPending || !prefsLoaded || (book && initialSpot === undefined))
    return <ReaderPending />;

  if (!book || !userId) return <ReaderMissingBook id={id ?? ""} query={readerPage} />;

  const themeColors = CANVAS_PALETTE[prefs.canvasTheme];

  // Mapped to existing tokens so dark mode keeps adapting.
  const chromeBg = hexToRgba(colors.bgBase, 0.95);
  const openMenu = (view: MenuView) => {
    setMenuView(view);
    setSheet("menu");
  };

  return (
    <View className="flex-1" style={{ backgroundColor: themeColors.background }} {...swipeHandlers}>
      <ReadiumReader
        ref={readerRef}
        bookKey={bookFileKey(userId, book.id)}
        initialSpot={initialSpot ?? undefined}
        initialSettings={prefsToSettings(prefs)}
        onReady={() => {
          setReaderState("ready");
          setReaderError(null);
        }}
        onError={(message) => {
          setReaderState("error");
          setReaderError(message);
        }}
        onPlace={onPlace}
        onSettle={onSettle}
        onChapterChange={({ jumped, ...next }) => {
          const readOn = !!place.href && place.href !== next.href && !jumped;
          if (readOn && sleepTimer?.kind === "end_of_chapter") expireSleepTimer();
          setPlace(next);
        }}
        onWordTapped={showWordPill}
        onPassageSelected={showPassagePill}
        onTap={selection ? dismissPill : toggleChrome}
        onPassageCommentTapped={setCommentSheet}
      />
      <ReaderLoadOverlays
        readerState={readerState}
        readerError={readerError}
        themeColors={themeColors}
        onBack={leave}
      />

      {chrome ? (
        <>
          <ReaderTopBar
            chromeBg={chromeBg}
            touches={barTouches}
            isTablet={isTablet}
            bookTitle={book.title}
            chapterTitle={place.title}
            chapter={chapterNow}
            isCurrentBookmarked={isCurrentBookmarked}
            onBack={leave}
            onOpenGoTo={() => setSheet("go-to")}
            onOpenSettings={() => setSheet("settings")}
            onBookmarkTap={onBookmarkTap}
          />
          <ReaderBottomBar
            bookId={book.id}
            chromeBg={chromeBg}
            touches={barTouches}
            isTablet={isTablet}
            progress={progress}
            chapterTitle={place.title}
            chapter={chapterNow}
            clubName={read?.name ?? null}
            presenceCount={live.others}
            sleepTimer={sleepTimer}
            sleepRemainingMs={sleepRemainingMs}
            onJump={(fraction) => readerRef.current?.jumpToProgress(fraction)}
            onOpenClub={() => setSheet("club")}
            onOpenMenu={openMenu}
          />
        </>
      ) : null}

      {listening ? (
        <TtsBar
          start={listening}
          language={book.language}
          onSentence={(sentence) => readerRef.current?.highlightSentence(sentence)}
          onChapterEnd={async (wanted) => {
            if (sleepTimer?.kind !== "end_of_chapter")
              return (await readerRef.current?.nextChapterText(wanted)) ?? null;
            expireSleepTimer();
            return null;
          }}
          onClose={stopListening}
        />
      ) : null}

      {/* After the bars, so they never cover it. */}
      {selection ? (
        <FloatingPill
          key={selection.spot}
          word={isWord}
          readId={readId}
          readName={read?.name}
          locked={locked}
          onUpgrade={setUpgradeFeature}
          {...pill}
        />
      ) : null}

      <ReaderToast message={toast} onHide={() => setToast(null)} />

      {sheet === "settings" ? (
        <TypographySheet
          prefs={prefs}
          bookId={book.id}
          onChangePrefs={changePrefs}
          onClose={closeSheet}
        />
      ) : null}

      <ReaderAiSheets
        bookId={book.id}
        bookTitle={book.title}
        readId={read?.id}
        targetLanguage={prefs.targetLanguage}
        writes={writes}
        word={wordSheet}
        onCloseWord={() => setWordSheet(null)}
        passage={passageSheet}
        onClosePassage={() => setPassageSheet(null)}
        chatSeed={chatSeed}
        onCloseChat={() => setChatSeed(null)}
        companionTool={companionTool}
        onCloseTool={() => setCompanionTool(null)}
        translateText={translateText}
        onCloseTranslate={() => setTranslateText(null)}
      />

      <MenuSheet
        visible={sheet === "menu"}
        view={menuView}
        bookTitle={book.title}
        bookAuthor={book.author}
        chapterTitle={place.title}
        inRead={!!read}
        onAction={handleMenuAction}
        locked={locked}
        onUpgrade={setUpgradeFeature}
        onClose={closeSheet}
      />

      {read && sheet === "club" ? (
        <ClubPanelSheet
          club={read}
          bookId={book.id}
          bookTitle={book.title}
          onOpenComment={(c) => {
            if (c.locator) setCommentSheet({ spot: encodeLocator(c.locator), text: c.quote ?? "" });
            closeSheet();
          }}
          onClose={closeSheet}
        />
      ) : null}

      <UpgradeSheet
        visible={upgradeFeature !== null}
        feature={upgradeFeature}
        onClose={() => setUpgradeFeature(null)}
      />

      {commentSheet ? (
        <PassageCommentSheet
          key={commentSheet.spot}
          bookId={book.id}
          passage={commentSheet}
          readId={readId}
          readName={read?.name}
          onClose={() => setCommentSheet(null)}
        />
      ) : null}

      {sheet === "highlights" ? (
        <HighlightsSheet
          bookTitle={book.title}
          bookAuthor={book.author}
          bookId={book.id}
          readId={readId}
          onNavigate={goTo}
          onClose={closeSheet}
        />
      ) : null}

      <SleepTimerSheet
        visible={sleepSheetOpen}
        active={sleepTimer}
        onPick={onPickSleepOption}
        onClose={() => setSleepSheetOpen(false)}
      />

      {sheet === "go-to" ? (
        <GoToSheet
          bookId={book.id}
          readId={readId}
          currentProgress={progress}
          loadToc={() => readerRef.current?.getToc() ?? []}
          loadHistory={() => positionHistoryRef.current}
          onClearHistory={() => {
            positionHistoryRef.current = [];
            void clearHistory(book.id).then((cleared) => {
              if (!cleared) setToast("Your reading history could not be cleared.");
            });
          }}
          onNavigate={goTo}
          onNavigateFraction={(p) => readerRef.current?.jumpToProgress(p)}
          onClose={closeSheet}
        />
      ) : null}

      {suggestedName ? (
        <BookmarkSheet suggested={suggestedName} onClose={closePrompt} onSave={saveBookmark} />
      ) : null}
    </View>
  );
}
