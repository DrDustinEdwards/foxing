// The reader's top bar: the way out, the book and chapter, the panel buttons, and the social layers.
import { opensInReader } from "@foxing/client/book-links";
import { useHydrated } from "capsomer/react/hooks";
import { Link } from "capsomer/react/link";
import type { LayerState, layerCounts } from "~/lib/reader/marks";

function ChromeButton({
  children,
  onClick,
  pressed,
  label,
}: {
  children: React.ReactNode;
  onClick: () => void;
  pressed?: boolean;
  /** Read out in place of the words shown, which it starts with. */
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      // The server draws the bar before its scripts run, and a tap then would be lost.
      disabled={!useHydrated()}
      className="fx-reader-toggle"
    >
      {children}
    </button>
  );
}

function LayerChip({
  label,
  on,
  count,
  onClick,
}: {
  label: string;
  on: boolean;
  count?: number | null;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      disabled={!useHydrated()}
      className="fx-reader-layer"
    >
      {label}
      {count ? <span className="fx-reader-panels-label">{count}</span> : null}
    </button>
  );
}

const OTHER_LAYERS = [
  ["read", "My read"],
  ["friends", "Close friends"],
  ["everyone", "Everyone"],
] as const;

export function ReaderTopBar({
  book,
  chapter,
  panel,
  onTogglePanel,
  onBookmark,
  bookmarked,
  onAsk,
  layers,
  onToggleLayer,
  counts,
  signedIn,
}: {
  signedIn: boolean;
  book: { slug: string; title: string };
  chapter: string;
  panel: string | null;
  onTogglePanel: (panel: "toc" | "type") => void;
  onBookmark: () => void;
  /** The page being read holds one of the reader's bookmarks. */
  bookmarked: boolean;
  /** Null where there is no companion to ask. */
  onAsk: (() => void) | null;
  layers: LayerState;
  onToggleLayer: (key: keyof LayerState) => void;
  counts: ReturnType<typeof layerCounts>;
}) {
  // Signed out there are no friends to show the notes of.
  const others = OTHER_LAYERS.filter(
    ([key]) => counts[key] !== null && (key !== "friends" || signedIn),
  );
  return (
    <header className="py-2 fx-reader-panels-row-3">
      <Link
        to={opensInReader(book.slug) ? "/library" : `/books/${book.slug}`}
        className="fx-reader-panels-link-2"
        aria-label={
          opensInReader(book.slug) ? "Close, back to your library" : "Close, back to book page"
        }
      >
        Close
      </Link>
      <h1 className="cap-text cap-clamp fx-reader-panels-box-2" data-align="center" data-lines="1">
        <span className="fx-reader-panels-title-3">{book.title}</span>
        {chapter ? (
          <span className="fx-reader-panels-label-11">
            {" "}
            {"·"} {chapter}
          </span>
        ) : null}
      </h1>
      <ChromeButton onClick={() => onTogglePanel("toc")} pressed={panel === "toc"}>
        Contents
      </ChromeButton>
      <ChromeButton
        onClick={() => onTogglePanel("type")}
        pressed={panel === "type"}
        label="Aa, text settings"
      >
        Aa
      </ChromeButton>
      {onAsk ? (
        <ChromeButton onClick={onAsk} label="Ask about this book">
          Ask
        </ChromeButton>
      ) : null}
      <ChromeButton onClick={onBookmark} pressed={bookmarked}>
        Bookmark
      </ChromeButton>

      {/* Social layer toggles: read your book with optional social layers overlaid. With no one else's, there is nothing to choose. */}
      {others.length > 0 ? (
        <div className="fx-reader-panels-row-4" role="group" aria-label="Reading layers">
          <span className="fx-reader-panels-label-12">Layers</span>
          {signedIn ? (
            <LayerChip label="Mine" on={layers.mine} onClick={() => onToggleLayer("mine")} />
          ) : null}
          {others.map(([key, label]) => (
            <LayerChip
              key={key}
              label={label}
              on={layers[key]}
              count={counts[key]}
              onClick={() => onToggleLayer(key)}
            />
          ))}
        </div>
      ) : null}
    </header>
  );
}
