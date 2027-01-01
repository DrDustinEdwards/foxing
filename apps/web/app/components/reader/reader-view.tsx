// The reading surface: a server shell that mounts the Readium engine client-side (lazy, so ts-toolkit never loads on
// catalog pages or during SSR). Writes go to /api/v1 from the browser; all but the reading log, which is tried again, show a failure.
import { WRITERS_OPEN } from "@foxing/client/not-open";
import type { AfterChapter, BookNotes } from "@foxing/types";
import { newId } from "capsomer/behavior/state-hooks";
import { useRemembered } from "capsomer/react/hooks";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { annotationPct } from "@foxing/core";
import type { DecorationRect } from "~/lib/reader/engine.client";
import {
  enrichSelectionLocator,
  type Locator,
  onPage,
  openingPlace,
  placeKey,
} from "~/lib/reader/locator";
import {
  LAYERS_KEY,
  layerCounts,
  type LayerState,
  parseLayers,
  type ReaderNote,
} from "~/lib/reader/marks";
import {
  parseSettings,
  type ReaderSettings,
  type ReaderTheme,
  SETTINGS_KEY,
  withChoice,
} from "~/lib/reader/settings";
import { chapterAt, ChapterLeft, type ReaderChapterRow } from "./chapter-left";
import { ChapterEnd } from "./chapter-end";
import { PageEdges, ProgressScrubber } from "./reader-scrubber";
import { usePageKeys, useReaderLayers, useReaderWrites, useReadingProgress } from "./reader-writes";
import { isDefinable, useReaderHelp } from "./reader-dictionary";
import type { NoteDraft } from "./reader-popovers";
import {
  ContentsList,
  SidePanel,
  SignInPrompt,
  TypographyControls,
  WriteStatus,
} from "./reader-panels";
import { ReaderTopBar } from "./reader-top-bar";
import { useReaderEngine } from "./use-reader-engine";
import { ReaderOpening } from "./reader-opening";

// What opens over a passage comes with the first one picked or tapped, not with the page.
const popovers = () => import("./reader-popovers");
const SelectionToolbar = lazy(() => popovers().then((m) => ({ default: m.SelectionToolbar })));
const NoteComposer = lazy(() => popovers().then((m) => ({ default: m.NoteComposer })));
const EditPopover = lazy(() => popovers().then((m) => ({ default: m.EditPopover })));
const AttributionPopover = lazy(() => popovers().then((m) => ({ default: m.AttributionPopover })));

// The finish button and what follows it: nothing of it is on the first screen.
const ChapterDone = lazy(() => import("./chapter-done").then((m) => ({ default: m.ChapterDone })));

interface ReaderViewProps {
  book: { id: string; slug: string; title: string };
  manifestUrl: string;
  drawTitles: boolean;
  signedIn: boolean;
  loginHref: string;
  layers: BookNotes;
  /** The read whose seat the reader holds for this book: its notes are a layer, and theirs can be shared with it. */
  read: { id: string; name: string } | null;
  initialLocator: Locator | null;
  /** A release on its writer's page: what to offer at the end of a chapter. */
  after: AfterChapter | null;
  /** The book's body chapters, for the time left and for finishing one. */
  chapters: ReaderChapterRow[];
  coverUrl: string | null;
  /**
   * A book kept on the reader's own computer (the Chrome extension): reads its files, in place of the network. Foxing has not read
   * such a book, so its AI help is not offered.
   */
  files?: typeof fetch;
}

/** A passage the reader picked. The id is the note's to be: a second press or a retry saves the same one. */
type Picked = { id: string; quote: string; locator: Locator };

/** What is open over the page: a picked passage, the note being written on it, or a mark that was tapped. */
type Open =
  | (Picked & { kind: "passage" })
  | (Picked & { kind: "draft"; draft: NoteDraft })
  // `anchor` is where the mark was tapped; null from the Contents list, and the popover then floats at the bottom.
  | { kind: "mark"; id: string; anchor: DecorationRect | null };

const never = () => () => {};

/**
 * The site's theme, read once as the reader mounts: what CANVAS_SCRIPT set aside, or, where it did not run (Back into the
 * reader inside one document), the document's own. Forgotten on leaving, since the theme button can change it after.
 */
function useSiteTheme() {
  const found = useRef<"light" | "dark">(null);
  useEffect(
    () => () => {
      delete document.documentElement.dataset.site;
    },
    [],
  );
  // Null on the server and while hydrating, which do not know it.
  return useSyncExternalStore(
    never,
    () => {
      const { site, theme } = document.documentElement.dataset;
      return (found.current ??= (site ?? theme) === "dark" ? "dark" : "light");
    },
    () => null,
  );
}

/** The document in the page's own theme while the reader is open, and back in the site's after (CANVAS_SCRIPT did the first paint). */
function useCanvas(theme: ReaderTheme, siteTheme: "light" | "dark" | null) {
  useLayoutEffect(() => {
    if (!siteTheme) return;
    const { dataset } = document.documentElement;
    dataset.canvas = theme;
    dataset.theme = theme === "dark" ? "dark" : "light";
    return () => {
      delete dataset.canvas;
      dataset.theme = siteTheme;
    };
  }, [theme, siteTheme]);
}

export function ReaderView(props: ReaderViewProps) {
  const { book, manifestUrl, drawTitles, signedIn, loginHref, initialLocator, read } = props;
  const { files } = props;
  const bookId = book.id;
  const readId = read?.id ?? null;
  const canShare = !!read;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [place, setPlace] = useState(initialLocator);
  const [pageEnd, setPageEnd] = useState(0);
  const [pct, setPct] = useState(annotationPct(initialLocator) ?? 0);
  const [chapterEnd, setChapterEnd] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const openNow = useRef(open);
  const unsavedRef = useRef(false);
  /** Words not yet saved, which a turned page or a new pick leaves open. */
  const holdsWords = (o: Open | null) =>
    o?.kind === "draft" || (o?.kind === "mark" && unsavedRef.current);
  useLayoutEffect(() => {
    openNow.current = open;
  });
  const [panel, setPanel] = useState<"toc" | "type" | "signIn" | "askSignIn" | null>(null);
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());

  // Settings and layers are kept in this browser (useRemembered): defaults on the server and while hydrating.
  const [storedSettings, rememberSettings] = useRemembered(SETTINGS_KEY);
  const siteTheme = useSiteTheme();
  const settings = useMemo(
    () => parseSettings(storedSettings, siteTheme ?? "light"),
    [storedSettings, siteTheme],
  );
  useCanvas(settings.theme, siteTheme);
  const [storedLayers, rememberLayers] = useRemembered(LAYERS_KEY);
  const layers = useMemo(() => parseLayers(storedLayers), [storedLayers]);
  // Signed out, the place is kept here too; the first visit after signing in opens at it and saves it to the account.
  const [keptPlace, keepPlace] = useRemembered(placeKey(bookId));
  const marks = useReaderLayers(bookId, readId, props.layers);
  const { annotations, others, replies, talk, popular } = marks;
  const bookmarks = annotations.filter((a) => a.type === "bookmark");
  const bookmark = bookmarks.find((b) => onPage(b.locator, place, pageEnd));
  // From the cache, so a change to an open mark shows, and one that is gone closes.
  const mark = open?.kind === "mark" ? open : null;
  const editing = mark && annotations.find((a) => a.id === mark.id);
  const attribution = mark && others.find((o) => o.id === mark.id);

  const requireSignIn = useCallback(
    (prompt: "signIn" | "askSignIn" = "signIn"): boolean => {
      if (signedIn) return true;
      setOpen(null);
      setPanel(prompt);
      return false;
    },
    [signedIn],
  );
  const writes = useReaderWrites({ bookId, readId, talk, requireSignIn });
  const { persistAnnotation, patchAnnotation, removeAnnotation } = writes;
  const { onPlace, jump } = useReadingProgress(bookId, initialLocator, writes.saveProgress);

  const { engine, failed, retry } = useReaderEngine(
    containerRef,
    { manifestUrl, drawTitles, files, initialLocator: openingPlace(keptPlace, initialLocator) },
    marks,
    layers,
    settings,
    {
      onPosition: (at, end) => {
        // The container's position, which a browser test waits on for a page turn or Contents jump.
        containerRef.current?.setAttribute(
          "data-position",
          `${at.href}@${String(at.locations?.progression ?? 0)}`,
        );
        setPlace(at);
        setPageEnd(end);
        setPct(annotationPct(at) ?? 0);
        // The page moved from under what was open on it. A note being written or changed stays, and so does a mark opened from the
        // Contents, whose page has yet to land.
        setOpen((o) => {
          if (o?.kind === "draft" || (o?.kind === "mark" && !o.anchor)) return o;
          // Its mark is off the page now, so it floats at the bottom.
          return o?.kind === "mark" && unsavedRef.current ? { ...o, anchor: null } : null;
        });
        if (signedIn) {
          onPlace(at);
          if (keptPlace) keepPlace(null);
        } else keepPlace(JSON.stringify(at));
      },
      onSelection: ({ text, locator, context }) =>
        setOpen((o) =>
          holdsWords(o)
            ? o
            : {
                kind: "passage",
                id: newId(),
                quote: text,
                locator: enrichSelectionLocator(locator, context, place?.locations),
              },
        ),
      onDecorationActivated: (id, anchor) =>
        setOpen((o) => (holdsWords(o) ? o : { kind: "mark", id, anchor })),
      onChapterEnd: setChapterEnd,
    },
  );

  const chapterIndex = chapterAt(props.chapters, place?.href);
  const companion = useReaderHelp(
    bookId,
    read?.id,
    files ? null : () => requireSignIn("askSignIn"),
  );
  usePageKeys(
    engine,
    !!(panel || companion.panel || editing || attribution || open?.kind === "draft"),
  );

  const updateSettings = (patch: Partial<ReaderSettings>) => {
    jump();
    rememberSettings(withChoice(storedSettings, patch));
  };
  const toggleLayer = (key: keyof LayerState) =>
    rememberLayers(JSON.stringify({ ...layers, [key]: !layers[key] }));

  const close = () => {
    setOpen(null);
    for (const f of Array.from(containerRef.current?.querySelectorAll("iframe") ?? [])) {
      f.contentWindow?.getSelection?.()?.removeAllRanges();
    }
  };

  /** For a write that has just finished: closes what it was about, and leaves anything the reader has opened since. */
  const closeIfOpen = (what: "passage" | "mark", id: string) => {
    const now = openNow.current;
    if (now?.id === id && (now.kind === "mark") === (what === "mark")) close();
  };

  const saveMark = async ({ id, quote, locator }: Picked, { color, text, share }: NoteDraft) => {
    if (!requireSignIn()) return;
    const body = text.trim() || undefined;
    const type = body ? ("note" as const) : ("highlight" as const);
    // On a failure what was picked and typed stays, to try again.
    if (await persistAnnotation({ id, type, locator, color, body, quote, share }))
      closeIfOpen("passage", id);
  };

  const toggleBookmark = () => {
    if (!requireSignIn() || !place) return;
    if (bookmark) removeAnnotation(bookmark.id);
    else void persistAnnotation({ id: newId(), type: "bookmark", locator: place });
  };

  const leavePage = () => setOpen((o) => (holdsWords(o) ? o : null));
  const goTo = (locator: Locator | null) => {
    setPanel(null);
    leavePage();
    if (!locator) return;
    jump();
    engine?.goToLocator(locator);
  };
  const openMark = (a: ReaderNote) => {
    goTo(a.locator);
    setOpen({ kind: "mark", id: a.id, anchor: null });
  };

  return (
    <div className="fx-reader-view-stack">
      <ReaderTopBar
        book={book}
        chapter={typeof place?.title === "string" ? place.title : ""}
        panel={panel}
        onTogglePanel={(p) => setPanel(panel === p ? null : p)}
        onBookmark={toggleBookmark}
        bookmarked={!!bookmark}
        onAsk={files ? null : () => companion.open()}
        layers={layers}
        onToggleLayer={toggleLayer}
        counts={layerCounts(others, popular, !!read, !!files)}
        signedIn={signedIn}
      />

      {/* Reading area */}
      <div className="relative fx-reader-view-box">
        {failed ? (
          <div className="fx-reader-view-grid" role="alert">
            <div className="cap-stack" data-gap="3">
              <p>This book did not open. Check your connection and try again.</p>
              <button type="button" className="cap-btn" onClick={retry}>
                Try again
              </button>
            </div>
          </div>
        ) : engine ? null : (
          <ReaderOpening title={book.title} coverUrl={props.coverUrl} />
        )}

        <PageEdges engine={engine} onTurn={leavePage} />

        {/* The engine iframe fills this box (see .readium-navigator-iframe in styles/reader-view.css),
            so it defines the reading column: centered, capped at a comfortable measure
            (~single 40rem column, wider for two-column mode). */}
        <div
          ref={containerRef}
          tabIndex={-1}
          data-testid="reader-container"
          className="relative fx-reader-view-box-2"
          style={{ maxWidth: !settings.scroll && settings.columns === 2 ? "64rem" : "40rem" }}
        />
      </div>

      {/* One row of one height under the page: the time left, or the finish button at a chapter's end. A row that
          came and went would resize the page, and the engine would lay it out again under the button. */}
      <div className="fx-chapter-strip">
        <ChapterLeft
          minutes={props.chapters[chapterIndex]?.minutes ?? null}
          progression={Number(place?.locations?.progression ?? 0)}
        />
        {signedIn && !props.after ? (
          <Suspense>
            <ChapterDone
              bookId={bookId}
              bookTitle={book.title}
              slug={book.slug}
              coverUrl={props.coverUrl}
              withRead={read?.name ?? null}
              chapters={props.chapters}
              index={chapterIndex}
              show={chapterEnd}
              onNext={(href) => {
                leavePage();
                jump();
                engine?.goToHref(href);
                // The finish button goes with its chapter, so the page takes the focus.
                containerRef.current?.focus();
              }}
            />
          </Suspense>
        ) : null}
      </div>

      {WRITERS_OPEN && props.after ? (
        <ChapterEnd after={props.after} show={chapterEnd} loginHref={signedIn ? null : loginHref} />
      ) : null}

      <ProgressScrubber
        pct={pct}
        onSeek={(v) => {
          setPct(v);
          leavePage();
          jump();
          engine?.goToTotalProgression(v / 100);
        }}
      />

      <Suspense>
        {/* Selection toolbar (bottom-center; robust across paginated/scroll) */}
        {open?.kind === "passage" ? (
          <SelectionToolbar
            // Sharing is asked for each passage, never carried to the next.
            key={open.id}
            canShare={canShare}
            saving={writes.savingNote}
            onColor={(color, share) => void saveMark(open, { color, text: "", share })}
            onNote={(share) => {
              if (!requireSignIn()) return;
              setOpen({ ...open, kind: "draft", draft: { color: "amber", text: "", share } });
            }}
            explainLabel={isDefinable(open.quote) ? "Define" : files ? null : "Explain"}
            onExplain={() => {
              close();
              companion.open(open.quote);
            }}
            onDismiss={close}
          />
        ) : null}

        {open?.kind === "draft" ? (
          <NoteComposer
            draft={open.draft}
            canShare={canShare}
            saving={writes.savingNote}
            onChange={(patch) => setOpen({ ...open, draft: { ...open.draft, ...patch } })}
            onSave={() => void saveMark(open, open.draft)}
            onCancel={close}
          />
        ) : null}

        {/* Edit popover for an existing highlight/note, anchored to the tapped passage */}
        {editing ? (
          <EditPopover
            key={editing.id}
            annotation={editing}
            anchor={mark!.anchor}
            unsavedRef={unsavedRef}
            onColor={(c) => patchAnnotation(editing.id, { color: c })}
            onSaveNote={(body) => patchAnnotation(editing.id, { body: body || null })}
            // Gone from the page at once; a refused delete brings it back, still open, with the error.
            onDelete={() => removeAnnotation(editing.id)}
            onClose={close}
          />
        ) : null}

        {/* Attribution popover for another reader's shared annotation: author, gated note,
          reactions, and the reply thread. */}
        {attribution ? (
          <AttributionPopover
            key={attribution.id}
            other={attribution}
            anchor={mark!.anchor}
            replies={replies.filter((c) => c.parentId === attribution.id)}
            revealed={revealed.has(attribution.id)}
            talk={talk}
            onReveal={() => setRevealed((prev) => new Set(prev).add(attribution.id))}
            onToggleLike={() => writes.toggleLike(attribution)}
            onReply={(id, body) => writes.postReply(attribution, id, body)}
            // Also called once a block of its writer is saved.
            onClose={() => closeIfOpen("mark", attribution.id)}
          />
        ) : null}
      </Suspense>

      {companion.panel}

      {panel === "toc" ? (
        <SidePanel title="Contents" onClose={() => setPanel(null)}>
          <ContentsList
            toc={engine?.toc ?? []}
            bookmarks={bookmarks}
            marks={annotations.filter((a) => a.type !== "bookmark" && a.locator)}
            onGoToHref={(href) => {
              leavePage();
              jump();
              engine?.goToHref(href);
              setPanel(null);
            }}
            onGoToLocator={goTo}
            onDelete={removeAnnotation}
            onOpenMark={openMark}
          />
        </SidePanel>
      ) : null}

      {panel === "type" ? (
        <SidePanel title="Text settings" onClose={() => setPanel(null)}>
          <TypographyControls settings={settings} onChange={updateSettings} />
        </SidePanel>
      ) : null}

      {panel === "signIn" || panel === "askSignIn" ? (
        <SignInPrompt
          ask={panel === "askSignIn"}
          loginHref={loginHref}
          onClose={() => setPanel(null)}
        />
      ) : null}

      <WriteStatus
        saving={writes.saving}
        writeError={writes.writeError}
        onDismiss={writes.dismissWriteError}
      />
    </div>
  );
}
