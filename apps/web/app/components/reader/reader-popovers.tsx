import { plural } from "@drdustinedwards/site-helpers/text";
import { personName } from "@foxing/client/read-words";
import { HIGHLIGHT_COLORS, type HighlightColor } from "@foxing/types";
import { newId } from "capsomer/behavior/state-hooks";
import type { ReaderNote } from "~/lib/reader/marks";
import type { DecorationRect } from "~/lib/reader/engine.client";
import {
  lazy,
  type RefObject,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { LikeButton } from "~/components/like-button";
import { RemoveButton } from "~/components/remove-button";
import { Swap } from "~/components/swap";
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

function Swatches({
  value,
  onPick,
  disabled,
}: {
  value?: string | null;
  onPick: (c: HighlightColor) => void;
  disabled?: boolean;
}) {
  return HIGHLIGHT_COLORS.map((c) => (
    <button
      key={c}
      type="button"
      title={`${c}: ${COLOR_MEANING[c]}`}
      aria-label={`Highlight: ${COLOR_MEANING[c]}`}
      aria-pressed={value === undefined ? undefined : value === c}
      disabled={disabled}
      onClick={() => onPick(c)}
      className="fx-reader-swatch"
      style={{ color: tintFor(c, "light") }}
    />
  ));
}

/** Escape closes what is open over the page, unless a question (a modal dialog) is open over that. */
function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog:modal")) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

/** A popover anchored to the tapped passage, flipped above when there is no room below and clamped to the viewport; measured after render (pos stays null until then) and whenever its size changes. */
function useAnchoredPopover(anchor: DecorationRect | null, onClose: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useEscape(onClose);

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

  // Focus moves in, so a keyboard or screen reader is told, and Escape reaches this window rather than the book's frame.
  const placed = !anchor || !!pos;
  useEffect(() => {
    if (!placed) return;
    const from = document.activeElement;
    ref.current?.focus({ preventScroll: true });
    return () => {
      if (from instanceof HTMLElement) from.focus({ preventScroll: true });
    };
  }, [placed]);

  return {
    ref,
    tabIndex: -1,
    "data-gap": "3",
    className: anchor ? "cap-stack fx-reader-pop" : "cap-stack fx-reader-pop fx-reader-pop-docked",
    style: !anchor ? undefined : (pos ?? { top: 0, left: 0, visibility: "hidden" as const }),
  };
}

// A note someone shared with the read: who wrote it, the note (behind a tap when its writer marked a spoiler), like, and replies.
export function AttributionPopover({
  other,
  anchor,
  replies,
  revealed,
  talk,
  onReveal,
  onToggleLike,
  onReply,
  onClose,
}: {
  other: ReaderNote;
  anchor: DecorationRect | null;
  replies: ReaderNote[];
  revealed: boolean;
  /** The chapters whose talk is open to the reader; null when they may answer nowhere. */
  talk: string[] | null;
  onReveal: () => void;
  onToggleLike: () => void;
  onReply: (id: string, body: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [replyText, setReplyText] = useState("");
  const [busy, setBusy] = useState(false);
  // One id per reply being written: sent again after an answer that got lost, it is saved once.
  const [replyId, setReplyId] = useState(() => newId());
  const pop = useAnchoredPopover(anchor, onClose);

  const gated = other.containsSpoilers;

  const submit = async () => {
    const body = replyText.trim();
    if (!body) return;
    // The reply shows at once, so the box empties at once; a failed write puts the text back.
    setBusy(true);
    setReplyText("");
    const ok = await onReply(replyId, body);
    setBusy(false);
    if (ok) setReplyId(newId());
    else setReplyText(body);
  };

  return (
    <div role="dialog" aria-label={`Annotation by ${personName(other.author)}`} {...pop}>
      <div className="cap-cluster" data-gap="3">
        <span
          className="fx-reader-popovers-label"
          style={{ background: tintFor((other.color as HighlightColor) ?? "amber", "light") }}
          aria-hidden
        >
          {personName(other.author).charAt(0).toUpperCase()}
        </span>
        <span className="cap-clamp fx-reader-popovers-label-2" data-lines="1">
          {personName(other.author)}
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

      {other.quote ? <p className="italic fx-reader-popovers-text">“{other.quote}”</p> : null}

      {other.body ? (
        // The revealed note takes the focus its button had.
        <Swap step={revealed}>
          {gated && !revealed ? (
            <button type="button" onClick={onReveal} className="cap-btn fx-full">
              <span className="fx-reader-popovers-label-4">Contains spoilers.</span> Tap to reveal.
            </button>
          ) : (
            <p className="fx-reader-popovers-text-2" tabIndex={gated ? -1 : undefined}>
              {other.body}
            </p>
          )}
        </Swap>
      ) : null}

      <div className="fx-reader-popovers-row-2">
        <LikeButton liked={other.likedByMe} count={other.likeCount} onToggle={onToggleLike} />
        <span className="cap-num">{plural(replies.length, "reply", "replies")}</span>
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
              <span className="fx-reader-popovers-label-7">{personName(r.author)}:</span>
              <span>{r.body}</span>
              <Suspense>
                <SafetyActions person={r.author} targetType="annotation" targetId={r.id} />
              </Suspense>
            </li>
          ))}
        </ul>
      ) : null}

      {/* A reply is to a read's group; a close friend's note has none. */}
      {!other.readId || !other.chapterId || !talk ? null : talk.includes(other.chapterId) ? (
        <div className="cap-stack" data-gap="3">
          <textarea
            // Words typed while it sends would be written over by a reply that failed.
            readOnly={busy}
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder="Reply to this passage"
            aria-label="Reply to this passage"
            maxLength={20_000}
            className="cap-input fx-full"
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
      ) : (
        <p className="fx-reader-popovers-text">Finish this chapter to join its talk.</p>
      )}
    </div>
  );
}

export function SelectionToolbar({
  onColor,
  onNote,
  explainLabel,
  onExplain,
  onDismiss,
  canShare,
  saving,
}: {
  onColor: (c: HighlightColor, share: boolean) => void;
  onNote: (share: boolean) => void;
  /** "Define" for a word (the free dictionary), "Explain" for a passage (the companion); null where neither can help with it. */
  explainLabel: string | null;
  onExplain: () => void;
  onDismiss: () => void;
  canShare: boolean;
  saving: boolean;
}) {
  // Asked for each note: nothing is shared with the read by surprise.
  const [share, setShare] = useState(false);
  return (
    <div role="group" aria-label="Highlight selection" className="fx-reader-popovers-row-4">
      <Swatches onPick={(c) => onColor(c, share)} disabled={saving} />
      <span className="fx-reader-popovers-label-8" aria-hidden />
      <button
        type="button"
        onClick={() => onNote(share)}
        disabled={saving}
        className="fx-reader-popovers-btn-6"
      >
        Note
      </button>
      {explainLabel ? (
        <button type="button" onClick={onExplain} className="fx-reader-popovers-btn-6">
          {explainLabel}
        </button>
      ) : null}
      {canShare ? (
        <button
          type="button"
          aria-pressed={share}
          onClick={() => setShare((s) => !s)}
          className="fx-reader-popovers-btn-7"
        >
          Share with my read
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

export interface NoteDraft {
  color: HighlightColor;
  text: string;
  share: boolean;
}

export function NoteComposer({
  draft,
  onChange,
  onSave,
  onCancel,
  canShare,
  saving,
}: {
  draft: NoteDraft;
  onChange: (patch: Partial<NoteDraft>) => void;
  onSave: () => void;
  onCancel: () => void;
  canShare: boolean;
  saving: boolean;
}) {
  useEscape(onCancel);
  return (
    <div
      role="dialog"
      aria-label="Add a note"
      className="cap-stack fx-reader-popovers-box"
      data-gap="3"
    >
      <div className="fx-reader-popovers-row-5">
        <Swatches value={draft.color} onPick={(color) => onChange({ color })} />
      </div>
      <textarea
        autoFocus
        // Words typed after Save would be lost when the box closes.
        readOnly={saving}
        value={draft.text}
        onChange={(e) => onChange({ text: e.target.value })}
        placeholder="Add a note"
        aria-label="Add a note"
        maxLength={20_000}
        className="cap-input fx-reader-note"
      />
      <div className="cap-spread" data-gap="3" data-align="center">
        {canShare ? (
          <label className="fx-reader-popovers-row-7">
            <input
              type="checkbox"
              checked={draft.share}
              onChange={(e) => onChange({ share: e.target.checked })}
            />
            Share with my read
          </label>
        ) : (
          <span />
        )}
        <div className="cap-cluster" data-gap="3">
          <button type="button" onClick={onCancel} className="fx-reader-popovers-btn-8">
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            className="fx-reader-popovers-btn-9"
          >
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
  unsavedRef,
  onColor,
  onSaveNote,
  onDelete,
  onClose,
}: {
  annotation: ReaderNote;
  anchor: DecorationRect | null;
  /** Set while the box holds words the note does not have yet, so a page turn leaves it open. */
  unsavedRef: RefObject<boolean>;
  onColor: (c: HighlightColor) => void;
  onSaveNote: (body: string) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [body, setBody] = useState(annotation.body ?? "");
  const pop = useAnchoredPopover(anchor, onClose);
  useEffect(() => {
    unsavedRef.current = body.trim() !== (annotation.body ?? "").trim();
    return () => {
      unsavedRef.current = false;
    };
  }, [body, annotation.body, unsavedRef]);

  // No full-screen backdrop: it would intercept every reader click and read as a frozen page.
  return (
    <div
      role="dialog"
      aria-label="Edit annotation"
      {...pop}
      className={`${pop.className} fx-reader-pop-narrow`}
    >
      <div className="fx-reader-popovers-row-5">
        <Swatches value={annotation.color} onPick={onColor} />
      </div>
      {annotation.quote ? (
        <p className="italic fx-reader-popovers-text-3">“{annotation.quote}”</p>
      ) : null}
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Add a note"
        aria-label="Add a note"
        maxLength={20_000}
        className="cap-input fx-full"
      />
      <div className="fx-between">
        {annotation.body ? (
          // A written note asks first; a bare highlight is one tap to make again.
          <RemoveButton
            className="fx-reader-popovers-btn-11"
            title="Delete this note?"
            body="It cannot be put back."
            action="Delete"
            remove={() => {
              onDelete();
              return Promise.resolve(true);
            }}
          />
        ) : (
          <button type="button" onClick={onDelete} className="fx-reader-popovers-btn-11">
            Delete
          </button>
        )}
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
