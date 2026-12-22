// The notes on a chapter's page: the leaders' and the group's, each followed by its answers. A seat likes and answers; the people
// leading pin a note and take one down; a note's own writer deletes it.
import { useDeleteAnnotation, useLikeAnnotation, usePinNote, useSaveNote } from "@foxing/client";
import type { ReadNote } from "@foxing/types";
import { useState } from "react";
import { SafetyActions } from "~/components/social/safety-actions";
import { FormError, Waiting } from "~/components/ui";
import { personName } from "@foxing/client/read-words";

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
  const [answering, setAnswering] = useState(false);
  // One id per answer being written: sending it again after a failure the server did not have saves it once.
  const [answerId, setAnswerId] = useState(() => crypto.randomUUID());
  const own = note.author?.id === viewerId;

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
    setAnswerId(crypto.randomUUID());
  }

  return (
    <li className="cap-card cap-stack" data-gap="3" data-reply={note.parentId ? "" : undefined}>
      {note.quote ? <blockquote className="fx-chapter-quote">{note.quote}</blockquote> : null}
      {note.body ? <p className="fx-club-thread-text">{note.body}</p> : null}
      <Waiting held={note.held} />
      <p className="fx-club-thread-caps">
        {note.isPinned ? "Pinned · " : ""}
        {own ? "You" : personName(note.author)}
      </p>
      <div className="cap-cluster" data-gap="4">
        <button
          type="button"
          className="fx-club-sections-btn"
          aria-pressed={note.likedByMe}
          disabled={own || like.pending}
          onClick={() => like.fire({ bookId, id: note.id, on: !note.likedByMe })}
        >
          {note.likeCount > 0 ? `Like · ${note.likeCount}` : "Like"}
        </button>
        {place.canReply ? (
          <button
            type="button"
            className="fx-club-sections-btn"
            onClick={() => setAnswering((v) => !v)}
          >
            {answering ? "Cancel" : "Answer"}
          </button>
        ) : null}
        {leads && !note.parentId ? (
          <button
            type="button"
            className="fx-club-sections-btn"
            disabled={pin.pending}
            onClick={() => pin.fire({ bookId, id: note.id, on: !note.isPinned })}
          >
            {note.isPinned ? "Unpin" : "Pin"}
          </button>
        ) : null}
        {own || leads ? (
          <button
            type="button"
            className="fx-club-sections-btn"
            disabled={remove.pending}
            onClick={() => remove.fire({ bookId, id: note.id })}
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
            aria-label="Your answer"
            className="cap-input py-2 fx-club-thread-input"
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
    <ul className="cap-stack fx-chapter-notes" data-gap="3">
      {notes.map((n) => (
        <Note key={n.id} note={n} place={place} />
      ))}
    </ul>
  );
}
