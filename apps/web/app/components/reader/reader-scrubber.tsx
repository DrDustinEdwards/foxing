import { useEffect, useRef, useState } from "react";
import type { ReaderEngine } from "~/lib/reader/engine.client";

const SEEK_INTERVAL_MS = 100;

/** The page's left and right edges, which turn it. */
export function PageEdges({ engine, onTurn }: { engine: ReaderEngine | null; onTurn: () => void }) {
  const turn = (to: "prev" | "next") => () => {
    onTurn();
    engine?.[to]();
  };
  return (
    <>
      <button
        type="button"
        onClick={turn("prev")}
        aria-label="Previous page"
        className="fx-reader-view-btn"
      />
      <button
        type="button"
        onClick={turn("next")}
        aria-label="Next page"
        className="fx-reader-view-btn-2"
      />
    </>
  );
}

export function ProgressScrubber({
  pct,
  onSeek,
}: {
  pct: number;
  onSeek: (percent: number) => void;
}) {
  // Dragging fires an input event per 0.5%; the page jump runs at most every 100 ms, and the last value always lands.
  // The thumb follows the pointer at once; the page jump is what is throttled.
  const [dragValue, setDragValue] = useState<number | null>(null);
  const lastSeek = useRef(0);
  const trailing = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (trailing.current) clearTimeout(trailing.current);
    },
    [],
  );
  const seek = (value: number) => {
    if (trailing.current) clearTimeout(trailing.current);
    const wait = lastSeek.current + SEEK_INTERVAL_MS - Date.now();
    if (wait <= 0) {
      lastSeek.current = Date.now();
      onSeek(value);
      return;
    }
    trailing.current = setTimeout(() => {
      lastSeek.current = Date.now();
      onSeek(value);
    }, wait);
  };
  return (
    <footer className="py-2 fx-reader-view-foot">
      <label className="fx-reader-view-row">
        <span className="cap-num" aria-hidden>
          {pct.toFixed(0)}%
        </span>
        <input
          type="range"
          min={0}
          max={100}
          step={0.5}
          value={dragValue ?? pct}
          aria-label="Reading progress"
          aria-valuetext={`${(dragValue ?? pct).toFixed(0)}% of the book`}
          className="fx-reader-view-input"
          onChange={(e) => {
            setDragValue(Number(e.target.value));
            seek(Number(e.target.value));
          }}
          onPointerUp={() => setDragValue(null)}
          onKeyUp={() => setDragValue(null)}
          onBlur={() => setDragValue(null)}
        />
      </label>
    </footer>
  );
}
