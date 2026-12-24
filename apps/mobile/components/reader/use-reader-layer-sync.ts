import { useEffect, useRef, type RefObject } from "react";
import { highlightPalette, useColors } from "@/constants/colors";
import type { HighlightColor } from "@foxing/core/enums";
import { encodeLocator } from "@/components/reader/readium-helpers";
import type { ReaderRef } from "@/components/reader/reader-types";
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
  useEffect(() => {
    if (!ready) return;
    readerRef.current?.setHighlightColors(highlightPalette(colors));
  }, [colors, ready, readerRef]);

  // The highlights this hook painted: one the reader deletes (here or on another device) is taken off the page.
  const painted = useRef(new Set<string>());
  useEffect(() => {
    if (!ready) return;
    const current = new Set<string>();
    for (const m of layers?.mine ?? []) {
      if (m.type === "highlight" && m.locator) {
        const spot = encodeLocator(m.locator);
        current.add(spot);
        readerRef.current?.addHighlight(spot, (m.color ?? "amber") as HighlightColor);
      }
    }
    for (const spot of painted.current) {
      if (!current.has(spot)) readerRef.current?.removeHighlight(spot);
    }
    painted.current = current;
  }, [ready, layers?.mine, readerRef]);

  useEffect(() => {
    if (!ready) return;
    const places = popularEnabled
      ? (layers?.popular ?? []).flatMap((p) => (p.locator ? [encodeLocator(p.locator)] : []))
      : [];
    readerRef.current?.setPopularHighlights(places, colors.textSecondary);
  }, [ready, layers?.popular, popularEnabled, colors.textSecondary, readerRef]);

  useEffect(() => {
    if (!ready) return;
    const markers = passageNotes(layers, readId).map((c) => ({
      spot: encodeLocator(c.locator!),
      text: c.quote ?? (c.locator?.text as { highlight?: string } | undefined)?.highlight ?? "",
    }));
    readerRef.current?.setPassageComments(markers, colors.brandUi);
  }, [ready, layers, readId, colors.brandUi, readerRef]);
}
