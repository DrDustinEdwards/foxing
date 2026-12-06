import { useEffect, useRef, useState } from "react";

const SEEK_INTERVAL_MS = 100;

export function ProgressScrubber({
  pct,
  background,
  onSeek,
}: {
  pct: number;
  background: string;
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
    <footer className="py-2 fx-reader-view-foot" style={{ background }}>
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
