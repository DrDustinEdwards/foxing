import { lazy, Suspense } from "react";
import type { SuggestedBook } from "../book-combobox";

// The combobox is about 47 KB gzipped and only an admin without a pick yet needs it, so it loads on demand.
const BookCombobox = lazy(() =>
  import("../book-combobox").then((m) => ({ default: m.BookCombobox })),
);

export function BookPicker({
  label,
  selected,
  onPick,
}: {
  label: string;
  selected: { id: string; title: string; author: string } | null;
  onPick: (book: SuggestedBook | null) => void;
}) {
  if (selected) {
    return (
      <div className="cap-field">
        <span className="fx-label">{label}</span>
        <div className="py-2 fx-book-picker-card">
          <span className="fx-book-picker-label">
            <span className="fx-book-picker-label-2">{selected.title}</span>
            <span className="cap-text" data-tone="dim">
              {" "}
              by {selected.author}
            </span>
          </span>
          <button
            type="button"
            onClick={() => onPick(null)}
            className="cap-keep fx-book-picker-btn"
          >
            Change
          </button>
        </div>
      </div>
    );
  }
  return (
    <Suspense
      fallback={
        <div className="cap-field" aria-busy="true">
          <span className="fx-label">{label}</span>
        </div>
      }
    >
      <BookCombobox label={label} onPick={onPick} />
    </Suspense>
  );
}
