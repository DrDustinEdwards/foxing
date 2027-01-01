import { useCompanion, useCreatePost, useMeetingThread } from "@foxing/client";
import { useEffect, useRef, useState } from "react";
import { CompanionStatus } from "@/components/reader/companion-status";
import { Button } from "@/components/ui/button";
import { confirmAct, Line, TextField, WRITING_MAX } from "@/components/ui/form-parts";
import { FormSheet } from "@/components/ui/form-sheet";

/** The draft is kept while the page is open, whether or not the sheet is: only the leader asks for another. */
interface DiscussionStarterSheetProps {
  visible: boolean;
  readId: string;
  bookId: string;
  chapterId: string;
  /** The chapter's own thread: the questions are posted there, behind the chapter's lock, and never in the read's open talk. */
  threadId?: string;
  /** For a meeting instead: `chapterId` is the last chapter it discusses, and the questions go in its own thread as a spoiler. */
  meeting?: { readId: string; meetingId: string; fromChapterId: string };
  onClose: () => void;
}

export function DiscussionStarterSheet({
  visible,
  readId,
  bookId,
  chapterId,
  threadId,
  meeting,
  onClose,
}: DiscussionStarterSheetProps) {
  const companion = useCompanion();
  const createPost = useCreatePost();
  const meetingThread = useMeetingThread();
  const [opening, setOpening] = useState("");
  // The last draft as it came: anything else in the box is the leader's own writing.
  const [draft, setDraft] = useState("");
  const { run } = companion;
  const fromChapterId = meeting?.fromChapterId;

  // What the box held when the draft was asked for. What the leader writes meanwhile is not replaced by it.
  const askedWith = useRef("");
  function take(answer: string | null) {
    if (!answer) return;
    setDraft(answer.trim());
    setOpening((now) => (now === askedWith.current ? answer.trim() : now));
  }
  const generate = async () => {
    askedWith.current = opening;
    take(
      await run({
        action: "discussion_starter",
        bookId,
        readId,
        forChapterId: chapterId,
        fromChapterId,
      }),
    );
  };
  const again = () =>
    opening.trim() === draft
      ? void generate()
      : confirmAct({
          title: "Draft again?",
          body: ["The new questions replace what you have written."],
          action: "Draft again",
          cancelLabel: "Keep mine",
          destructive: true,
          perform: () => void generate(),
        });

  const first = useRef(generate);
  useEffect(() => {
    first.current = generate;
  });
  const empty = !opening;
  const asks = useRef(false);
  useEffect(() => {
    if (!visible) asks.current = false;
    else if (!asks.current && empty) {
      asks.current = true;
      void first.current();
    }
  }, [visible, empty]);

  function close() {
    companion.reset();
    createPost.reset();
    meetingThread.reset();
    onClose();
  }

  async function post() {
    const to = meeting ? (await meetingThread.run(meeting))?.threadId : threadId;
    if (!to) return;
    const sent = await createPost.run({
      readId: meeting?.readId ?? readId,
      threadId: to,
      content: opening.trim(),
      hasSpoiler: !!meeting,
    });
    if (!sent) return;
    setOpening("");
    close();
  }

  if (!visible) return null;
  return (
    <FormSheet
      title="Questions drafted by AI"
      action={meeting ? "Post to the meeting's thread" : "Post to the chapter's talk"}
      busy={createPost.pending || meetingThread.pending}
      disabled={!opening.trim() || companion.pending}
      error={meetingThread.error ?? createPost.error}
      onClose={close}
      onSave={() => void post()}
    >
      <TextField
        label="Questions"
        tall={180}
        maxLength={WRITING_MAX}
        value={opening}
        onChangeText={setOpening}
        placeholder="What do you want to discuss?"
      />
      {companion.pending ? (
        <Line tone="dim" accessibilityLiveRegion="polite">
          Drafting questions…
        </Line>
      ) : (
        <Button quiet label="Draft again" onPress={again} />
      )}
      <CompanionStatus
        companion={companion}
        onAnswer={take}
        planLine="Drafted questions come with Plus. You can still write your own above."
      />
    </FormSheet>
  );
}
