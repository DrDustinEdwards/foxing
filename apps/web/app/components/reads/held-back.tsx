import { useFinishChapter, useRevealChapter } from "@foxing/client";
import { EmptyState, FormError } from "~/components/ui";

/** A chapter's group talk, held back until the reader has finished the chapter or asks for it. */
export function HeldBack({
  readId,
  bookId,
  chapterId,
}: {
  readId: string;
  bookId: string;
  chapterId: string;
}) {
  const finish = useFinishChapter();
  const reveal = useRevealChapter();
  const pending = finish.pending || reveal.pending;
  return (
    <EmptyState title="The group's notes and talk open when you finish this chapter.">
      <div className="cap-cluster" data-gap="4">
        <button
          type="button"
          className="cap-btn"
          data-variant="primary"
          disabled={pending}
          onClick={() => finish.fire({ bookId, chapterId })}
        >
          I have finished it
        </button>
        <button
          type="button"
          className="cap-btn"
          disabled={pending}
          onClick={() => reveal.fire({ readId, chapterId })}
        >
          Show me anyway
        </button>
      </div>
      <FormError error={finish.error ?? reveal.error} />
    </EmptyState>
  );
}
