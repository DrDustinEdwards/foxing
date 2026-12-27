import type { HighlightColor } from "@foxing/core";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "capsomer/react/dialog";
import { opensInReader } from "@foxing/client/book-links";
import { ButtonLink, Link } from "capsomer/react/link";
import type { TocEntry } from "~/lib/reader/engine.client";
import { type Locator, tintFor } from "~/lib/reader/locator";
import {
  FONT_SIZE_RANGE,
  LINE_HEIGHT_RANGE,
  MARGIN_RANGE,
  type ReaderSettings,
  type ReaderTheme,
  READING_CANVAS,
} from "~/lib/reader/settings";
import type { LayerState, layerCounts, ReaderNote } from "~/lib/reader/marks";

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
    <button type="button" aria-pressed={on} onClick={onClick} className="fx-reader-layer">
      {label}
      {count ? <span className="fx-reader-panels-label">{count}</span> : null}
    </button>
  );
}

export function SidePanel({
  title,
  children,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      placement="right"
      size="sm"
      className="fx-reader-sheet"
    >
      <DialogHeader divider>
        <DialogTitle className="fx-reader-panels-title">{title}</DialogTitle>
      </DialogHeader>
      <DialogBody>{children}</DialogBody>
    </Dialog>
  );
}

function Stepper({
  label,
  value,
  display,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="cap-spread" data-gap="4" data-align="center">
      <span className="fx-reader-panels-label-2">{label}</span>
      <div className="cap-cluster" data-gap="3">
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, Math.round((value - step) * 100) / 100))}
          className="fx-reader-panels-btn-4"
        >
          −
        </button>
        <span className="cap-text fx-reader-panels-label-3" data-align="center">
          {display}
        </span>
        <button
          type="button"
          aria-label={`Increase ${label}`}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, Math.round((value + step) * 100) / 100))}
          className="fx-reader-panels-btn-4"
        >
          +
        </button>
      </div>
    </div>
  );
}

const THEMES: [ReaderTheme, string][] = [
  ["light", "Light"],
  ["sepia", "Sepia"],
  ["dark", "Dark"],
];

export function TypographyControls({
  settings,
  onChange,
}: {
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
}) {
  return (
    <div className="cap-stack">
      <div className="cap-stack" data-gap="3">
        <span className="fx-small-dim">Theme</span>
        <div className="cap-cluster" data-gap="3">
          {THEMES.map(([t, name]) => (
            <button
              key={t}
              type="button"
              aria-pressed={settings.theme === t}
              onClick={() => onChange({ theme: t })}
              className="fx-reader-theme"
              style={{ background: READING_CANVAS[t].bg, color: READING_CANVAS[t].text }}
            >
              {name}
            </button>
          ))}
        </div>
      </div>

      <Stepper
        label="Font size"
        value={settings.fontSize}
        display={`${Math.round(settings.fontSize * 100)}%`}
        min={FONT_SIZE_RANGE.min}
        max={FONT_SIZE_RANGE.max}
        step={FONT_SIZE_RANGE.step}
        onChange={(v) => onChange({ fontSize: v })}
      />
      <Stepper
        label="Line height"
        value={settings.lineHeight}
        display={settings.lineHeight.toFixed(1)}
        min={LINE_HEIGHT_RANGE.min}
        max={LINE_HEIGHT_RANGE.max}
        step={LINE_HEIGHT_RANGE.step}
        onChange={(v) => onChange({ lineHeight: v })}
      />
      <Stepper
        label="Margins"
        value={settings.margin}
        display={`${settings.margin}`}
        min={MARGIN_RANGE.min}
        max={MARGIN_RANGE.max}
        step={MARGIN_RANGE.step}
        onChange={(v) => onChange({ margin: v })}
      />

      <label className="cap-switch cap-spread" data-gap="4" data-align="center">
        <span className="fx-reader-panels-label-2">Scroll</span>
        <input
          type="checkbox"
          role="switch"
          aria-checked={settings.scroll}
          checked={settings.scroll}
          onChange={(e) => onChange({ scroll: e.target.checked })}
        />
      </label>

      {!settings.scroll ? (
        <div className="cap-spread" data-gap="4" data-align="center">
          <span className="fx-reader-panels-label-2">Columns</span>
          <div className="cap-cluster" data-gap="3">
            {[1, 2].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={settings.columns === n}
                onClick={() => onChange({ columns: n as 1 | 2 })}
                className="fx-reader-cols"
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ContentsList({
  toc,
  bookmarks,
  marks,
  onGoToHref,
  onGoToLocator,
  onDelete,
  onOpenMark,
}: {
  toc: TocEntry[];
  bookmarks: ReaderNote[];
  marks: ReaderNote[];
  onGoToHref: (href: string) => void;
  onGoToLocator: (locator: Locator | null) => void;
  onDelete: (id: string) => void;
  onOpenMark: (a: ReaderNote) => void;
}) {
  return (
    <div className="cap-stack" data-gap="7">
      <nav aria-label="Table of contents">
        <ul className="fx-reader-panels-stack">
          {/* By place: a part and its first chapter may share one address. */}
          {toc.map((t, i) => (
            <li key={i}>
              <button
                type="button"
                className="fx-reader-panels-btn-5"
                onClick={() => onGoToHref(t.href)}
              >
                {t.title}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {bookmarks.length > 0 ? (
        <div className="cap-stack" data-gap="3">
          <h3 className="fx-small-dim">Bookmarks</h3>
          <ul className="fx-reader-panels-stack">
            {bookmarks.map((b) => (
              <li key={b.id} className="cap-cluster" data-gap="3">
                <button
                  type="button"
                  className="fx-reader-panels-btn-6"
                  onClick={() => onGoToLocator(b.locator)}
                >
                  {typeof b.locator?.title === "string" ? b.locator.title : "Bookmark"}
                </button>
                <button
                  type="button"
                  className="fx-text-btn"
                  onClick={() => onDelete(b.id)}
                  aria-label={`Remove bookmark: ${typeof b.locator?.title === "string" ? b.locator.title : "Bookmark"}`}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {marks.length > 0 ? (
        <div className="cap-stack" data-gap="3">
          <h3 className="fx-small-dim">Highlights & notes</h3>
          <ul className="fx-reader-panels-stack">
            {marks.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  className="items-start fx-reader-panels-btn-8"
                  onClick={() => onOpenMark(a)}
                >
                  <span
                    className="fx-reader-panels-label-5"
                    style={{
                      background: tintFor((a.color as HighlightColor) ?? "amber", "light"),
                    }}
                    aria-hidden
                  />
                  <span className="cap-stack cap-grow" data-gap="1">
                    {a.quote ? <span className="cap-clamp fx-ui">{a.quote}</span> : null}
                    {a.body ? (
                      <span className="items-start fx-reader-panels-label-8">
                        <span className="fx-reader-panels-label-9">Note</span>
                        <span className="cap-clamp">{a.body}</span>
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function SignInPrompt({
  ask,
  loginHref,
  onClose,
}: {
  /** They pressed Ask, which needs Plus as well as an account. */
  ask: boolean;
  loginHref: string;
  onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      size="sm"
      closeButton={false}
    >
      <DialogHeader>
        <DialogTitle>{ask ? "Sign in to ask" : "Sign in to save"}</DialogTitle>
        <DialogDescription>
          {ask
            ? "Asking about a book is part of Foxing Plus."
            : "Sign in to keep highlights, notes, and your place."}
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <DialogClose part="cancel">Keep reading</DialogClose>
        <ButtonLink to={loginHref} variant="primary">
          Sign in
        </ButtonLink>
      </DialogFooter>
    </Dialog>
  );
}

export function WriteStatus({
  saving,
  writeError,
  onDismiss,
}: {
  saving: boolean;
  writeError: string | null;
  onDismiss: () => void;
}) {
  return (
    <>
      {/* Always on the page, so its words are read out when they come (styles/reader-panels.css hides it empty). */}
      <p className="fx-small-dim fx-reader-panels-text" role="status">
        {saving ? "Saving..." : null}
      </p>

      {writeError ? (
        <div className="py-2 fx-small-dim fx-reader-panels-card-2" role="alert">
          <span>{writeError}</span>
          <button type="button" className="fx-text-btn" onClick={onDismiss}>
            Dismiss
          </button>
        </div>
      ) : null}
    </>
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
