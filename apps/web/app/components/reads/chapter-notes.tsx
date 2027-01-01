// The notes on a chapter's page: the leaders' and the group's, each followed by its answers. A seat likes and answers; the people
// leading pin a note and take one down; a note's own writer deletes it.
import { useDeleteAnnotation, useLikeAnnotation, usePinNote, useSaveNote } from "@foxing/client";
import type { ReadNote } from "@foxing/types";
import { newId } from "capsomer/behavior/state-hooks";
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { useState } from "react";
import { LikeButton } from "~/components/like-button";
import { SafetyActions } from "~/components/social/safety-actions";
import { Swap } from "~/components/swap";
import { FormError, Waiting } from "~/components/ui";
import { personName } from "@foxing/client/read-words";
import { must } from "~/lib/read-form";
import "~/styles/clubs.css";

export type NotePlace = {
  readId: string;
  bookId: string;
  chapterId: string;
  viewerId: string;
  leads: boolean;
  /** The group's talk is open to this reader and they may write in it. */
  canReply: boolean;
};

function Note({ note, place }: { note: ReadNote; place: NotePlace }) {
  const { bookId, viewerId, leads } = place;
  const like = useLikeAnnotation();
  const pin = usePinNote();
  const remove = useDeleteAnnotation();
  const save = useSaveNote();
  const removing = useConfirmAction<true>();
  const [answering, setAnswering] = useState(false);
  // One id per answer being written: sending it again after a failure the server did not have saves it once.
  const [answerId, setAnswerId] = useState(() => newId());
  const own = note.author?.id === viewerId;
  const [revealed, setRevealed] = useState(false);

  async function answer(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = String(new FormData(e.currentTarget).get("body") ?? "").trim();
    if (!body) return;
    const saved = await save.run({
      id: answerId,
      type: "comment",
      bookId,
      chapterId: place.chapterId,
      parentId: note.parentId ?? note.id,
      body,
      visibility: "read",
      readId: place.readId,
    });
    if (!saved) return;
    setAnswering(false);
    setAnswerId(newId());
  }

  return (
    <li className={`cap-card cap-stack${note.parentId ? " fx-reply" : ""}`} data-gap="3">
      {note.quote ? <blockquote className="fx-chapter-quote">{note.quote}</blockquote> : null}
      {note.body ? (
        // The revealed note takes the focus its button had.
        <Swap step={revealed}>
          {note.containsSpoilers && !own && !revealed ? (
            <button type="button" className="cap-btn" onClick={() => setRevealed(true)}>
              Contains spoilers. Tap to reveal.
            </button>
          ) : (
            <p className="fx-club-thread-text" tabIndex={note.containsSpoilers ? -1 : undefined}>
              {note.body}
            </p>
          )}
        </Swap>
      ) : null}
      <Waiting held={note.held} />
      <p className="fx-small-dim">
        {note.isPinned ? "Pinned · " : ""}
        {own ? "You" : personName(note.author)}
      </p>
      <div className="cap-cluster" data-gap="4">
        <LikeButton
          liked={note.likedByMe}
          count={note.likeCount}
          disabled={own || like.pending}
          onToggle={() => like.fire({ bookId, id: note.id, on: !note.likedByMe })}
        />
        {place.canReply ? (
          <button type="button" className="fx-text-btn" onClick={() => setAnswering((v) => !v)}>
            {answering ? "Cancel" : "Answer"}
          </button>
        ) : null}
        {leads && !note.parentId ? (
          <button
            type="button"
            className="fx-text-btn"
            disabled={pin.pending}
            onClick={() => pin.fire({ bookId, id: note.id, on: !note.isPinned })}
          >
            {note.isPinned ? "Unpin" : "Pin"}
          </button>
        ) : null}
        {own || leads ? (
          <button
            type="button"
            className="fx-text-btn"
            disabled={remove.pending}
            onClick={(e) => removing.ask(true, e.currentTarget)}
          >
            {own ? "Delete" : "Take down"}
          </button>
        ) : null}
        <SafetyActions person={note.author} targetType="annotation" targetId={note.id} />
      </div>
      {answering ? (
        <form onSubmit={(e) => void answer(e)} className="cap-stack" data-gap="2">
          <textarea
            name="body"
            rows={2}
            required
            maxLength={20_000}
            aria-label="Your answer"
            className="cap-input py-2 fx-full"
          />
          <button
            type="submit"
            className="cap-btn"
            data-variant="primary"
            data-size="sm"
            disabled={save.pending}
          >
            Post answer
          </button>
        </form>
      ) : null}
      <FormError error={like.error ?? pin.error ?? remove.error ?? save.error} />
      <ConfirmDialog
        open={removing.subject !== null}
        title={own ? "Delete this note?" : `Take down ${personName(note.author)}'s note?`}
        body={["Nobody here sees it any more. It cannot be put back."]}
        action={own ? "Delete" : "Take it down"}
        cancelLabel="Keep it"
        perform={async () => must(await remove.run({ bookId, id: note.id }))}
        {...removing.props}
      />
    </li>
  );
}

export function NoteList({
  notes,
  place,
  empty,
}: {
  notes: ReadNote[];
  place: NotePlace;
  empty: string;
}) {
  if (notes.length === 0)
    return (
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {empty}
      </p>
    );
  return (
    <ul className="cap-stack" data-gap="3">
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      {notes.map((n) => (
        <Note key={n.id} note={n} place={place} />
      ))}
    </ul>
  );
}
