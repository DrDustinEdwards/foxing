import { readStored } from "capsomer/behavior/hooks";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CreateEngineOptions, ReaderEngine } from "~/lib/reader/engine.client";
import {
  highlightSpecs,
  type LayerState,
  popularSpecs,
  type splitLayers,
} from "~/lib/reader/marks";
import { parseSettings, type ReaderTheme, SETTINGS_KEY } from "~/lib/reader/settings";

/**
 * Opens the book in `container` (Readium is loaded in the browser alone), draws the marks as they change, and closes it. The
 * listeners called are those of the last render; `retry` opens the book again after a failure.
 */
export function useReaderEngine(
  container: RefObject<HTMLDivElement | null>,
  book: Pick<CreateEngineOptions, "manifestUrl" | "drawTitles" | "initialLocator">,
  marks: Pick<ReturnType<typeof splitLayers>, "annotations" | "others" | "popular">,
  layers: LayerState,
  theme: ReaderTheme,
  listeners: CreateEngineOptions["listeners"],
) {
  const [engine, setEngine] = useState<ReaderEngine | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(listeners);
  useLayoutEffect(() => {
    latest.current = listeners;
  });

  const { manifestUrl } = book;
  useEffect(() => {
    let closed = false;
    let opened: ReaderEngine | null = null;
    void (async () => {
      try {
        const { createEngine } = await import("~/lib/reader/engine.client");
        if (closed || !container.current) return;
        const made = await createEngine({
          ...book,
          container: container.current,
          // From the browser's store: a render holds the defaults until the page has hydrated.
          settings: parseSettings(readStored(SETTINGS_KEY)),
          listeners: {
            onPosition: (at, end) => latest.current.onPosition(at, end),
            onSelection: (picked) => latest.current.onSelection(picked),
            onDecorationActivated: (id, rect) => latest.current.onDecorationActivated(id, rect),
            onChapterEnd: (at) => latest.current.onChapterEnd(at),
          },
        });
        if (closed) return void made.destroy();
        opened = made;
        setEngine(made);
      } catch (error) {
        console.error("[reader] could not open", manifestUrl, error);
        if (!closed) setFailed(true);
      }
    })();
    return () => {
      closed = true;
      setEngine(null);
      void opened?.destroy();
    };
    // oxlint-disable-next-line react/exhaustive-deps -- once per book: the rest of `book` is fixed for the page
  }, [manifestUrl, attempt]);

  const { annotations, others, popular } = marks;
  useEffect(() => {
    engine?.applyHighlights(highlightSpecs(annotations, others, layers), theme);
    engine?.applyPopular(popularSpecs(popular, layers), theme);
  }, [engine, annotations, others, popular, layers, theme]);

  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };
  return { engine, failed, retry };
}
