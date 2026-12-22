// Discussion questions for one chapter, drafted from that chapter's own text and the chapters before it, for the leader to edit. They
// are posted into the chapter's thread, which its lock covers, so nobody who has not finished the chapter sees them.
import { useCompanion, useCreateChapterPost } from "@foxing/client";
import { Link } from "capsomer/react/link";
import { useCallback, useEffect, useState } from "react";
import { FormError } from "../ui";

export default function LeadQuestions({
  readId,
  bookId,
  chapterId,
  title,
}: {
  readId: string;
  bookId: string;
  chapterId: string;
  title: string;
}) {
  const ai = useCompanion();
  const post = useCreateChapterPost();
  const [text, setText] = useState("");
  const [posted, setPosted] = useState(false);
  const { run } = ai;

  const take = (answer: string | null) => answer && setText(answer.trim());
  const draft = useCallback(
    () =>
      void run({ action: "discussion_starter", bookId, readId, forChapterId: chapterId }).then(
        take,
      ),
    [run, bookId, readId, chapterId],
  );
  useEffect(draft, [draft]);

  if (posted) {
    return (
      <p className="cap-text" data-size="small" role="status">
        Posted in this chapter's talk.{" "}
        <Link to={`/reads/${readId}/chapters/${chapterId}`} className="link">
          See it
        </Link>
      </p>
    );
  }
  return (
    <form
      className="cap-stack"
      data-gap="2"
      onSubmit={(e) => {
        e.preventDefault();
        void post
          .run({ readId, chapterId, content: text.trim() })
          .then((ok) => ok && setPosted(true));
      }}
    >
      <textarea
        rows={8}
        maxLength={10000}
        value={ai.pending ? ai.text : text}
        readOnly={ai.pending}
        onChange={(e) => setText(e.target.value)}
        aria-label={`Questions for ${title}`}
        placeholder={ai.pending ? "Drafting…" : "Write your questions for this chapter."}
        className="cap-input py-2 fx-club-new-input"
      />
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        Drafted by AI from this chapter. Edit it before you post. It goes in this chapter's talk, so
        only readers who have finished the chapter see it.
      </p>
      {ai.consentRequired ? (
        <div className="cap-stack" data-gap="2">
          <p className="cap-text" data-size="small">
            AI help is run by Anthropic. The chapter's text is sent to Anthropic to write the draft.
          </p>
          <div>
            <button type="button" className="cap-btn" onClick={() => void ai.consent().then(take)}>
              Agree and continue
            </button>
          </div>
        </div>
      ) : null}
      <div className="cap-cluster" data-gap="3">
        <button
          type="submit"
          className="cap-btn"
          disabled={ai.pending || post.pending || !text.trim()}
        >
          {post.pending ? "Posting..." : "Post to the chapter"}
        </button>
        <button
          type="button"
          className="cap-btn"
          data-variant="secondary"
          disabled={ai.pending}
          onClick={draft}
        >
          Draft again
        </button>
      </div>
      <FormError error={ai.consentRequired ? null : (ai.error ?? post.error)} />
    </form>
  );
}
