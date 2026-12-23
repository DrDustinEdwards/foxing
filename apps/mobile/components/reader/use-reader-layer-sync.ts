import { useEffect, useMemo, useRef, type RefObject } from "react";
import { highlightPalette, useColors } from "@/constants/colors";
import type { HighlightColor } from "@/components/reader/floating-pill";
import { encodeLocator } from "@/components/reader/readium-helpers";
import type { PassageCommentMarker, ReaderRef } from "@/components/reader/reader-types";
import { passageNotes } from "@/lib/passage-notes";
import type * as W from "@foxing/types";

// Pushes the reader's own highlights, popular highlights and passage comments into the native reader.
export function useReaderLayerSync({
  readerRef,
  ready,
  layers,
  readId,
  popularEnabled,
}: {
  readerRef: RefObject<ReaderRef | null>;
  ready: boolean;
  layers: W.BookNotes | undefined;
  readId: string | null;
  popularEnabled: boolean;
}) {
  const colors = useColors();
  const palette = useMemo<Record<HighlightColor, string>>(() => highlightPalette(colors), [colors]);

  useEffect(() => {
    if (!ready) return;
    readerRef.current?.setHighlightColors(palette);
  }, [palette, ready, readerRef]);

  // The highlights this hook painted: one the reader deletes (here or on another device) is taken off the page.
  const painted = useRef(new Set<string>());
  useEffect(() => {
    if (!ready) return;
    const current = new Set<string>();
    for (const m of layers?.mine ?? []) {
      if (m.type === "highlight" && m.locator) {
        const cfi = encodeLocator(m.locator);
        current.add(cfi);
        readerRef.current?.addHighlight(cfi, (m.color ?? "amber") as HighlightColor);
      }
    }
    for (const cfi of painted.current) {
      if (!current.has(cfi)) readerRef.current?.removeHighlight(cfi);
    }
    painted.current = current;
  }, [ready, layers?.mine, readerRef]);

  useEffect(() => {
    if (!ready) return;
    if (!popularEnabled) {
      readerRef.current?.setPopularHighlights([]);
      return;
    }
    const list = (layers?.popular ?? [])
      .filter((p) => p.count >= 3 && p.locator)
      .map((p) => ({ text: p.normalizedText, cfi: encodeLocator(p.locator!), count: p.count }));
    readerRef.current?.setPopularHighlights(list, colors.textTertiary);
  }, [ready, layers?.popular, popularEnabled, colors.textTertiary, readerRef]);

  useEffect(() => {
    if (!ready) return;
    const markers: PassageCommentMarker[] = passageNotes(layers, readId).map((c) => ({
      cfi: encodeLocator(c.locator!),
      passageText:
        c.quote ?? (c.locator?.text as { highlight?: string } | undefined)?.highlight ?? "",
    }));
    readerRef.current?.setPassageComments(markers, colors.brandUi);
  }, [ready, layers, readId, colors.brandUi, readerRef]);
}
