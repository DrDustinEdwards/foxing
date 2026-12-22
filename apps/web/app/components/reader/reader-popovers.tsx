import { NativeSelect } from "capsomer/react/select-native";
import { type HighlightColor, highlightColorValues } from "@foxing/core";
import type {
  AnnotationAuthor,
  ReaderAnnotation,
  ReaderComment,
  ReaderOther,
} from "./reader-types";
import type { DecorationRect } from "~/lib/reader/engine.client";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { tintFor } from "~/lib/reader/locator";

const SafetyActions = lazy(() =>
  import("~/components/social/safety-actions").then((m) => ({ default: m.SafetyActions })),
);

const COLOR_MEANING: Record<HighlightColor, string> = {
  amber: "Key ideas",
  auburn: "Emotional",
  yellow: "Important",
  sage: "Love it",
  cobalt: "Research",
  crimson: "Question",
  purple: "Disagree",
};

/** A popover anchored to the tapped passage, flipped above when there is no room below and clamped to the viewport; measured after render (pos stays null until then) and whenever its size changes. */
function useAnchoredPopover(
  anchor: DecorationRect | null,
  onClose: () => void,
  canvas: { bg: string; text: string },
) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useLayoutEffect(() => {
    if (!anchor || !ref.current) {
      setPos(null);
      return;
    }
    const pad = 8;
    const el = ref.current;
    const place = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const centerX = anchor.left + anchor.width / 2;
      const left = Math.max(pad, Math.min(centerX - w / 2, window.innerWidth - w - pad));
      const below = anchor.top + anchor.height + pad;
      const top =
        below + h + pad <= window.innerHeight ? below : Math.max(pad, anchor.top - h - pad);
      setPos({ top, left });
    };
    place();
    const resized = new ResizeObserver(place);
    resized.observe(el);
    return () => resized.disconnect();
  }, [anchor]);

  const colors = { background: canvas.bg, color: canvas.text };
  return {
    ref,
    "data-gap": "3",
    className: anchor ? "cap-stack fx-reader-pop" : "cap-stack fx-reader-pop fx-reader-pop-docked",
    style: !anchor
      ? colors
      : pos
        ? { top: pos.top, left: pos.left, ...colors }
        : { top: 0, left: 0, visibility: "hidden" as const, ...colors },
  };
}

function authorName(a: AnnotationAuthor): string {
  return a.displayName ?? a.username ?? "A reader";
}

// Another reader's shared annotation: author, note (spoiler/progress gated), like, and replies, which post into a shared club (a picker only when more than one).
export function AttributionPopover({
  other,
  anchor,
  canvas,
  replies,
  revealed,
  shareableClubs,
  onReveal,
  onToggleLike,
  onReply,
  onClose,
}: {
  other: ReaderOther;
  anchor: DecorationRect | null;
  canvas: { bg: string; text: string };
  replies: ReaderComment[];
  revealed: boolean;
  shareableClubs: { id: string; name: string }[];
  onReveal: () => void;
  onToggleLike: () => void;
  onReply: (clubId: string, body: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [replyText, setReplyText] = useState("");
  const [clubId, setClubId] = useState(shareableClubs[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const pop = useAnchoredPopover(anchor, onClose, canvas);

  const gated = other.gate.spoiler || other.gate.ahead;
  const gateLabel = other.gate.spoiler ? "Contains spoilers" : "Ahead of where you are";
  const canReply = shareableClubs.length > 0;

  const submit = async () => {
    const body = replyText.trim();
    if (!body || !clubId) return;
    // The reply shows at once, so the box empties at once; a failed write puts the text back.
    setBusy(true);
    setReplyText("");
    const ok = await onReply(clubId, body);
    setBusy(false);
    if (!ok) setReplyText(body);
  };

  return (
    <div role="dialog" aria-label={`Annotation by ${authorName(other.author)}`} {...pop}>
      <div className="cap-cluster" data-gap="3">
        <span
          className="fx-reader-popovers-label"
          style={{ background: tintFor((other.color as HighlightColor) ?? "amber", "light") }}
          aria-hidden
        >
          {authorName(other.author).charAt(0).toUpperCase()}
        </span>
        <span className="cap-clamp fx-reader-popovers-label-2" data-lines="1">
          {authorName(other.author)}
        </span>
        {other.isPinned ? <span className="fx-reader-popovers-label-3">Pinned</span> : null}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="fx-reader-popovers-btn"
        >
          ✕
        </button>
      </div>

      {other.selectedText ? (
        <p className="italic fx-reader-popovers-text">“{other.selectedText}”</p>
      ) : null}

      {other.body ? (
        gated && !revealed ? (
          <button type="button" onClick={onReveal} className="cap-btn fx-reader-popovers-btn-2">
            <span className="fx-reader-popovers-label-4">{gateLabel}.</span> Tap to reveal.
          </button>
        ) : (
          <p className="fx-reader-popovers-text-2">{other.body}</p>
        )
      ) : null}

      <div className="fx-reader-popovers-row-2">
        <button
          type="button"
          aria-pressed={other.likedByMe}
          onClick={onToggleLike}
          className="fx-reader-popovers-btn-3"
        >
          {other.likedByMe ? "Liked" : "Like"}
          {other.likeCount > 0 ? (
            <span className="fx-reader-popovers-label-5">{other.likeCount}</span>
          ) : null}
        </button>
        <span className="cap-num">
          {replies.length} {replies.length === 1 ? "reply" : "replies"}
        </span>
      </div>

      <Suspense>
        <SafetyActions
          person={other.author}
          targetType="annotation"
          targetId={other.id}
          onBlocked={onClose}
        />
      </Suspense>

      {replies.length > 0 ? (
        <ul className="fx-reader-popovers-stack">
          {replies.map((r) => (
            <li key={r.id} className="fx-reader-popovers-item">
              <span className="fx-reader-popovers-label-7">{authorName(r.author)}:</span>
              <span>{r.body}</span>
              <Suspense>
                <SafetyActions person={r.author} targetType="annotation" targetId={r.id} />
              </Suspense>
            </li>
          ))}
        </ul>
      ) : null}

      {canReply ? (
        <div className="fx-reader-popovers-stack-2">
          {shareableClubs.length > 1 ? (
            <NativeSelect
              aria-label="Reply in club"
              value={clubId}
              onChange={(e) => setClubId(e.target.value)}
              options={shareableClubs.map((cl) => ({ value: cl.id, label: cl.name }))}
            />
          ) : null}
          <textarea
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder="Reply to this passage"
            aria-label="Reply to this passage"
            className="cap-input fx-reader-popovers-btn-2"
          />
          <div className="justify-end fx-reader-popovers-row-3">
            <button
              type="button"
              disabled={busy || !replyText.trim()}
              onClick={() => void submit()}
              className="fx-reader-popovers-btn-4"
            >
              Reply
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function SelectionToolbar({
  onColor,
  onNote,
  explainLabel,
  onExplain,
  onDismiss,
  canvas,
  canShareToClub,
}: {
  onColor: (c: HighlightColor, shareToClub: boolean) => void;
  onNote: () => void;
  /** "Define" for a word (the free dictionary), "Explain" for a passage (the companion). */
  explainLabel: string;
  onExplain: () => void;
  onDismiss: () => void;
  canvas: { bg: string; text: string };
  canShareToClub: boolean;
}) {
  // An explicit per-annotation opt-in: nothing is club-shared by surprise.
  const [share, setShare] = useState(false);
  return (
    <div
      role="toolbar"
      aria-label="Highlight selection"
      className="fx-reader-popovers-row-4"
      style={{ background: canvas.bg, color: canvas.text }}
    >
      {highlightColorValues.map((c) => (
        <button
          key={c}
          type="button"
          title={`${c}: ${COLOR_MEANING[c]}`}
          aria-label={`Highlight: ${COLOR_MEANING[c]}`}
          onClick={() => onColor(c, share)}
          className="fx-reader-popovers-btn-5"
          style={{ background: tintFor(c, "light") }}
        />
      ))}
      <span className="fx-reader-popovers-label-8" aria-hidden />
      <button type="button" onClick={onNote} className="fx-reader-popovers-btn-6">
        Note
      </button>
      <button type="button" onClick={onExplain} className="fx-reader-popovers-btn-6">
        {explainLabel}
      </button>
      {canShareToClub ? (
        <button
          type="button"
          aria-pressed={share}
          onClick={() => setShare((s) => !s)}
          className="fx-reader-popovers-btn-7"
        >
          Share to club
        </button>
      ) : null}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="fx-reader-popovers-btn-6"
      >
        ✕
      </button>
    </div>
  );
}

export function NoteComposer({
  draft,
  onChange,
  onSave,
  onCancel,
  canvas,
  canShareToClub,
}: {
  draft: { color: HighlightColor; text: string };
  onChange: (d: { color: HighlightColor; text: string }) => void;
  onSave: (shareToClub: boolean) => void;
  onCancel: () => void;
  canvas: { bg: string; text: string };
  canShareToClub: boolean;
}) {
  const [share, setShare] = useState(false);
  return (
    <div
      className="cap-stack fx-reader-popovers-box"
      data-gap="3"
      style={{ background: canvas.bg, color: canvas.text }}
    >
      <div className="fx-reader-popovers-row-5">
        {highlightColorValues.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Color: ${COLOR_MEANING[c]}`}
            aria-pressed={draft.color === c}
            onClick={() => onChange({ ...draft, color: c })}
            className="fx-reader-swatch"
            style={{ background: tintFor(c, "light") }}
          />
        ))}
      </div>
      <textarea
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- composer opens on explicit user action
        autoFocus
        value={draft.text}
        onChange={(e) => onChange({ ...draft, text: e.target.value })}
        placeholder="Add a note"
        aria-label="Add a note"
        className="cap-input fx-reader-note"
      />
      <div className="cap-spread" data-gap="3" data-align="center">
        {canShareToClub ? (
          <label className="fx-reader-popovers-row-7">
            <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
            Share to club
          </label>
        ) : (
          <span />
        )}
        <div className="cap-cluster" data-gap="3">
          <button type="button" onClick={onCancel} className="fx-reader-popovers-btn-8">
            Cancel
          </button>
          <button type="button" onClick={() => onSave(share)} className="fx-reader-popovers-btn-9">
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

export function EditPopover({
  annotation,
  anchor,
  canvas,
  onColor,
  onSaveNote,
  onDelete,
  onClose,
}: {
  annotation: ReaderAnnotation;
  anchor: DecorationRect | null;
  canvas: { bg: string; text: string };
  onColor: (c: HighlightColor) => void;
  onSaveNote: (body: string) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [body, setBody] = useState(annotation.body ?? "");
  const pop = useAnchoredPopover(anchor, onClose, canvas);

  // No full-screen backdrop: it would intercept every reader click and read as a frozen page.
  return (
    <div
      role="dialog"
      aria-label="Edit annotation"
      {...pop}
      className={`${pop.className} fx-reader-pop-narrow`}
    >
      <div className="fx-reader-popovers-row-5">
        {highlightColorValues.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Color: ${COLOR_MEANING[c]}`}
            aria-pressed={annotation.color === c}
            onClick={() => onColor(c)}
            className="fx-reader-popovers-btn-10"
            style={{ background: tintFor(c, "light") }}
          />
        ))}
      </div>
      {annotation.selectedText ? (
        <p className="italic fx-reader-popovers-text-3">“{annotation.selectedText}”</p>
      ) : null}
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Add a note"
        aria-label="Add a note"
        className="cap-input fx-reader-popovers-btn-2"
      />
      <div className="fx-reader-popovers-row-8">
        <button type="button" onClick={onDelete} className="fx-reader-popovers-btn-11">
          Delete
        </button>
        <div className="cap-cluster" data-gap="3">
          <button type="button" onClick={onClose} className="fx-reader-popovers-btn-8">
            Close
          </button>
          <button
            type="button"
            onClick={() => onSaveNote(body.trim())}
            className="fx-reader-popovers-btn-9"
          >
            Save note
          </button>
        </div>
      </div>
    </div>
  );
}
