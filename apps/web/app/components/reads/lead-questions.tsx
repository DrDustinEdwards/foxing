// Discussion questions for one chapter, drafted from that chapter's own text and the chapters before it, for the leader to edit. They
// are posted into the chapter's thread, which its lock covers, so nobody who has not finished the chapter sees them. A meeting's
// questions cover the run of chapters it discusses and go in the meeting's own thread, marked as a spoiler.
import {
  useCompanion,
  useCreateChapterPost,
  useCreatePost,
  useMeetingThread,
} from "@foxing/client";
import { Link } from "capsomer/react/link";
import { useState } from "react";
import { FormError } from "../ui";

export default function LeadQuestions({
  readId,
  readHref,
  bookId,
  chapterId,
  title,
  meeting,
}: {
  readId: string;
  /** The read's page, where a chapter's questions are posted; a meeting's go to its own thread. */
  readHref?: string;
  bookId: string;
  /** The chapter the questions are for; a meeting's last. */
  chapterId: string;
  title: string;
  /** For a meeting: its first chapter, the club or read it belongs to, and where that one's thread pages live. */
  meeting?: { id: string; fromChapterId: string; ofId: string; base: string };
}) {
  const ai = useCompanion();
  const toChapter = useCreateChapterPost();
  const toThread = useCreatePost();
  const thread = useMeetingThread();
  const post = meeting ? toThread : toChapter;
  const [text, setText] = useState("");
  const [posted, setPosted] = useState<string | null>(null);
  // What the leader had written before a draft took its place, to put back.
  const [kept, setKept] = useState("");

  async function send() {
    const content = text.trim();
    if (!meeting) {
      const ok = await toChapter.run({ readId, chapterId, content });
      return ok && setPosted(`${readHref ?? `/reads/${readId}`}/chapters/${chapterId}`);
    }
    const made = await thread.run({ readId: meeting.ofId, meetingId: meeting.id });
    if (!made) return;
    const { ofId, base } = meeting;
    const ok = await toThread.run({
      readId: ofId,
      threadId: made.threadId,
      content,
      hasSpoiler: true,
    });
    if (ok) setPosted(`${base}/t/${made.threadId}`);
  }

  const take = (answer: string | null) => {
    if (!answer) return;
    setKept(text);
    setText(answer.trim());
  };
  const draft = () =>
    void ai
      .run({
        action: "discussion_starter",
        bookId,
        readId,
        forChapterId: chapterId,
        fromChapterId: meeting?.fromChapterId,
      })
      .then(take);

  if (posted) {
    return (
      <p className="cap-text" data-size="small" role="status">
        {meeting ? "Posted in the meeting's thread." : "Posted in this chapter's talk."}{" "}
        <Link to={posted} className="link">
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
        void send();
      }}
    >
      <textarea
        rows={8}
        maxLength={10000}
        value={ai.pending ? ai.text : text}
        readOnly={ai.pending}
        onChange={(e) => setText(e.target.value)}
        aria-label={`Questions for ${title}`}
        placeholder={ai.pending ? "Drafting..." : "Write your questions."}
        className="cap-input py-2 fx-full"
      />
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {meeting
          ? "AI can draft them from the chapters this meeting discusses. Edit a draft before you post. It goes in the meeting's thread, marked as a spoiler."
          : "AI can draft them from this chapter. Edit a draft before you post. It goes in this chapter's talk, so only readers who have finished the chapter see it."}
      </p>
      {ai.consentRequired ? (
        <div className="cap-stack" data-gap="2">
          <p className="cap-text" data-size="small">
            AI help is run by Anthropic. To write the draft, these are sent to Anthropic: the
            chapters the questions cover, summaries of the ones before, and your intros.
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
          disabled={ai.pending || post.pending || thread.pending || !text.trim()}
        >
          {post.pending
            ? "Posting..."
            : meeting
              ? "Post to the meeting's thread"
              : "Post to the chapter"}
        </button>
        <button
          type="button"
          className="cap-btn"
          data-variant="secondary"
          disabled={ai.pending}
          onClick={draft}
        >
          Draft with AI
        </button>
        {kept && kept !== text ? (
          <button
            type="button"
            className="cap-btn"
            data-variant="quiet"
            disabled={ai.pending}
            onClick={() => {
              setText(kept);
              setKept(text);
            }}
          >
            Put back what was here
          </button>
        ) : null}
      </div>
      <FormError error={ai.consentRequired ? null : (ai.error ?? thread.error ?? post.error)} />
    </form>
  );
}
