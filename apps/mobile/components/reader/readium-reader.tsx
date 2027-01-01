import * as Sentry from "@sentry/react-native";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { View } from "react-native";
import type { HighlightColor } from "@foxing/core/enums";
import { useFlushOnUnmount } from "./use-flush-on-unmount";
import { BookFileProblem, ensureBookFile } from "@/lib/book-file";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import {
  ReadiumView,
  type ReadiumViewRef,
  type Locator,
  type Preferences,
  type DecorationGroup,
  type Decoration,
  type SelectionAction,
  type SelectionEvent,
  type PublicationReadyEvent,
  type DecorationActivatedEvent,
} from "react-native-readium";

import type {
  PassagePillState,
  ReaderChapterPlace,
  ReaderRef,
  ReaderSettings,
  TocItem,
  WordPillState,
} from "@/components/reader/reader-types";
import { Colors, highlightPalette } from "@/constants/colors";
import { forgetBook, getChapterText } from "@/lib/epub-content";
import {
  chapterWordsPerPage,
  closestPosition,
  decodeLocator,
  encodeLocator,
  sameFile,
  settingsToReadiumPreferences,
  tocFromLinks,
  isOneWord,
  toSoftTint,
} from "./readium-helpers";

const PASSAGE_COMMENT_GROUP = "passage-comment-markers";
// A non-empty array makes EpubReaderFragment install our ActionMode.Callback, which scripts/patch-readium.mjs makes return false so
// Android shows no toolbar.
const SELECTION_ACTIONS: SelectionAction[] = [{ id: "highlight", label: "Highlight" }];

/** The places of these that are in the chapter on the page: Readium looks for a decoration's words in that chapter only. */
const marksIn = (href: string | null, spots: string[], style: Decoration["style"]): Decoration[] =>
  spots.flatMap((spot, i) => {
    const locator = decodeLocator(spot);
    return locator && href && sameFile(locator.href, href)
      ? [{ id: String(i), locator, style }]
      : [];
  });

interface ReadiumReaderProps {
  bookKey: string;
  initialSpot?: string;
  initialSettings: ReaderSettings;
  onReady: () => void;
  onError: (message: string) => void;
  /** The page changed; `fraction` is null where the book does not say how far in it is. */
  onPlace: (spot: string, fraction: number | null) => void;
  /** The reader stayed on a page other than the one the book opened at. */
  onSettle: (page: {
    spot: string;
    fraction: number | null;
    words: number;
    jumped: boolean;
  }) => void;
  onChapterChange: (chapter: ReaderChapterPlace) => void;
  onWordTapped: (word: WordPillState) => void;
  onPassageSelected: (passage: PassagePillState) => void;
  onTap: () => void;
  onPassageCommentTapped: (passage: PassagePillState) => void;
}

export const ReadiumReader = forwardRef<ReaderRef, ReadiumReaderProps>(
  function ReadiumReader(props, ref) {
    const { bookKey, initialSpot, initialSettings, onTap } = props;
    // Read through a ref: the callbacks change every render, and an effect that ran again for them would remount ReadiumView at
    // initialLocation (chapter 1 with no saved position).
    const host = useRef(props);
    useLayoutEffect(() => {
      host.current = props;
    });
    const viewRef = useRef<ReadiumViewRef>(null);
    const [highlights, setHighlights] = useState<ReadonlyMap<string, HighlightColor>>(new Map());
    const [palette, setPalette] = useState(() => highlightPalette(Colors.light));
    const [comments, setComments] = useState<{ marks: PassagePillState[]; color: string }>();
    const [popular, setPopular] = useState<{ spots: string[]; color: string }>();
    const [sentence, setSentence] = useState<Locator | null>(null);
    const [preferences, setPreferences] = useState<Preferences>(() =>
      settingsToReadiumPreferences(initialSettings),
    );
    // As state too, so the marks follow the chapter.
    const [currentHref, setCurrentHref] = useState<string | null>(null);
    // Readium cannot open an HTTPS URL (the native side silently stays loading), so download first and mount ReadiumView once the file is local.
    const [localUri, setLocalUri] = useState<string | null>(null);

    // Once: publication-ready never reaches us on some builds, so the first place reported counts too.
    const readyFiredRef = useRef(false);
    const fireReadyOnce = useCallback(() => {
      if (readyFiredRef.current) return;
      readyFiredRef.current = true;
      host.current.onReady();
    }, []);
    const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const settledRef = useRef<string | null>(null);
    const currentLocatorRef = useRef<Locator | null>(null);
    const jumpedRef = useRef(false);
    const tocRef = useRef<TocItem[]>([]);
    const positionsRef = useRef<Locator[]>([]);
    // Words on one page of the current chapter, for the reading-speed samples.
    const pageWordsRef = useRef<{ href: string; words: number } | null>(null);

    const decorations: DecorationGroup[] = useMemo(
      () => [
        {
          name: "highlights",
          decorations: [...highlights].flatMap(([id, color]) => {
            const locator = decodeLocator(id);
            return locator
              ? [{ id, locator, style: { type: "highlight", tint: palette[color] } }]
              : [];
          }),
        },
        {
          name: "popular-highlights",
          decorations: popular
            ? marksIn(currentHref, popular.spots, {
                type: "highlight",
                tint: toSoftTint(popular.color),
              })
            : [],
        },
        {
          name: PASSAGE_COMMENT_GROUP,
          decorations: comments
            ? marksIn(
                currentHref,
                comments.marks.map((m) => m.spot),
                { type: "underline", tint: comments.color },
              )
            : [],
        },
        {
          name: "tts-sentence",
          decorations: sentence
            ? [
                {
                  id: sentence.text?.highlight ?? "",
                  locator: sentence,
                  style: { type: "highlight", tint: palette.yellow },
                },
              ]
            : [],
        },
      ],
      [highlights, palette, popular, comments, sentence, currentHref],
    );

    const settle = useCallback((locator: Locator) => {
      const spot = encodeLocator(locator);
      const jumped = jumpedRef.current;
      jumpedRef.current = false;
      if (spot === settledRef.current) return;
      settledRef.current = spot;
      host.current.onSettle({
        spot,
        fraction: locator.locations?.totalProgression ?? null,
        words: pageWordsRef.current?.href === locator.href ? pageWordsRef.current.words : 0,
        jumped,
      });
    }, []);

    useFlushOnUnmount(settleTimerRef, currentLocatorRef, settle);

    const measurePage = useCallback(async () => {
      const href = currentLocatorRef.current?.href;
      if (!href) return;
      const words = await chapterWordsPerPage(bookKey, href, positionsRef.current);
      if (words > 0 && currentLocatorRef.current?.href === href) {
        pageWordsRef.current = { href, words };
      }
    }, [bookKey]);

    const handleLocationChange = useCallback(
      (locator: Locator) => {
        const previous = currentLocatorRef.current;
        currentLocatorRef.current = locator;
        setCurrentHref(locator.href);
        fireReadyOnce();
        if (previous?.href !== locator.href) {
          setSentence((spoken) => (spoken?.href === locator.href ? spoken : null));
          void measurePage();
        }
        if (previous?.href !== locator.href || previous?.title !== locator.title) {
          host.current.onChapterChange({
            href: locator.href,
            title: locator.title ?? "",
            jumped: jumpedRef.current,
          });
        }
        host.current.onPlace(encodeLocator(locator), locator.locations?.totalProgression ?? null);
        // The first place is where the book opened, which is not a page read, and saving it would write chapter 1 over a saved place.
        if (!previous) return;
        if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
        settleTimerRef.current = setTimeout(() => {
          settleTimerRef.current = null;
          settle(locator);
        }, 1500);
      },
      [settle, fireReadyOnce, measurePage],
    );

    const handlePublicationReady = useCallback(
      (event: PublicationReadyEvent) => {
        tocRef.current = tocFromLinks(event.tableOfContents);
        positionsRef.current = event.positions;
        // On Android the first place can come before the positions do.
        void measurePage();
        fireReadyOnce();
      },
      [fireReadyOnce, measurePage],
    );

    useEffect(() => {
      let canceled = false;
      void (async () => {
        try {
          forgetBook();
          const uri = await ensureBookFile(bookKey);
          if (!canceled) setLocalUri(uri);
        } catch (e) {
          if (canceled) return;
          Sentry.captureException(e);
          // Only the words written for the reader are shown; any other failure is the phone's own.
          host.current.onError(
            e instanceof BookFileProblem
              ? e.message
              : "The book could not be opened. Try again in a moment.",
          );
        }
      })();
      return () => {
        canceled = true;
      };
    }, [bookKey]);

    // A book that has reported nothing by now is said to be stuck, with the way back, rather than shown as open. A later report
    // still clears this.
    useEffect(() => {
      if (!localUri) return;
      const t = setTimeout(() => {
        if (!readyFiredRef.current)
          host.current.onError("The book is taking too long to open. Go back and try again.");
      }, 30_000);
      return () => clearTimeout(t);
    }, [localUri]);

    const handleSelectionChange = useCallback((event: SelectionEvent) => {
      const text = event.selectedText?.trim();
      if (!text || !event.locator) return;
      const spot = encodeLocator(event.locator);
      if (!isOneWord(text)) {
        host.current.onPassageSelected({ text, spot });
        return;
      }
      const { before = "", highlight = text, after = "" } = event.locator.text ?? {};
      host.current.onWordTapped({
        text,
        spot,
        surroundingText: `${before}${highlight}${after}`.trim(),
      });
    }, []);

    const handleDecorationActivated = useCallback(
      (event: DecorationActivatedEvent) => {
        // Only comment markers open a sheet; ignore activations from other decoration groups.
        const mark =
          event.group === PASSAGE_COMMENT_GROUP && comments?.marks[Number(event.decoration.id)];
        if (mark) host.current.onPassageCommentTapped(mark);
      },
      [comments],
    );

    useImperativeHandle(ref, () => {
      const jumpTo = (locator: Locator | null | undefined) => {
        if (!locator) return;
        jumpedRef.current = true;
        viewRef.current?.goTo(locator);
      };
      return {
        goTo: (spot) => jumpTo(decodeLocator(spot)),
        jumpToProgress: (fraction) => jumpTo(closestPosition(positionsRef.current, fraction)),
        applySettings: (s) => setPreferences(settingsToReadiumPreferences(s)),
        addHighlight: (spot, color) => setHighlights((all) => new Map(all).set(spot, color)),
        removeHighlight: (spot) =>
          setHighlights((all) => new Map([...all].filter(([id]) => id !== spot))),
        setHighlightColors: setPalette,
        setPassageComments: (marks, color) => setComments({ marks, color }),
        setPopularHighlights: (spots, color) => setPopular({ spots, color }),
        // By its words alone: the chapter's text does not say where on the page they are.
        highlightSentence: (words) => {
          const at = currentLocatorRef.current;
          setSentence(
            words && at ? { href: at.href, type: at.type, text: { highlight: words } } : null,
          );
        },
        getChapterText: async () => {
          const at = currentLocatorRef.current;
          if (!at) return { text: "", progression: 0 };
          const text = await getChapterText(bookKey, at.href);
          return { text, progression: at.locations?.progression ?? 0 };
        },
        nextChapterText: async (wanted) => {
          const positions = positionsRef.current;
          const here = currentLocatorRef.current?.href;
          const files = [...new Set(positions.map((p) => p.href))];
          // The page and the positions can write one file's name differently.
          const at = here ? files.findIndex((f) => sameFile(f, here)) : -1;
          for (const href of at < 0 ? [] : files.slice(at + 1)) {
            const text = await getChapterText(bookKey, href);
            const start = positions.find((p) => p.href === href);
            if (!text || !start) continue;
            if (!wanted()) return null;
            viewRef.current?.goTo(start);
            // The sentence marked next is in this chapter, though the page has yet to turn to it.
            handleLocationChange(start);
            return { text, progression: 0 };
          }
          return null;
        },
        getToc: () => tocRef.current,
      };
    }, [bookKey, handleLocationChange]);

    // Single short tap with tight tolerance so swipes and long-presses pass through to Readium.
    const tapGesture = useMemo(
      () =>
        Gesture.Tap()
          .maxDuration(250)
          .maxDistance(10)
          .onEnd((_e, success) => {
            if (success) onTap();
          })
          .runOnJS(true),
      [onTap],
    );

    // A new `file` would reload the publication at initialLocation.
    const file = useMemo(
      () => (localUri ? { url: localUri, initialLocation: decodeLocator(initialSpot) } : null),
      [localUri, initialSpot],
    );

    // No internal loading overlay: the host renders "Loading book…" and covers the empty View until the EPUB is downloaded.
    return (
      <View style={{ flex: 1, backgroundColor: initialSettings.theme.background }}>
        {file ? (
          <GestureDetector gesture={tapGesture}>
            <View style={{ flex: 1 }}>
              <ReadiumView
                ref={viewRef}
                file={file}
                preferences={preferences}
                decorations={decorations}
                selectionActions={SELECTION_ACTIONS}
                onLocationChange={handleLocationChange}
                onPublicationReady={handlePublicationReady}
                onSelectionChange={handleSelectionChange}
                onDecorationActivated={handleDecorationActivated}
                style={{ flex: 1 }}
              />
            </View>
          </GestureDetector>
        ) : null}
      </View>
    );
  },
);
