// The button that finishes a chapter at its last lines, and what finishing it looks like. The reader loads this file
// only for a signed-in reader, after the book is on screen.
import { plural } from "@drdustinedwards/site-helpers/text";
import { useFinishChapter } from "@foxing/client";
import { opensInReader } from "@foxing/client/book-links";
import { ButtonLink } from "capsomer/react/link";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { ReaderChapterRow } from "./chapter-left";
import { ChapterBars } from "~/components/chapter-bars";
import { CoverImage } from "~/components/cover-image";
import { TailTip } from "~/components/tail";
import { FormError, noun } from "~/components/ui";
import { Wordmark } from "~/components/wordmark";
import { bookHref } from "~/lib/book-href";

export function ChapterDone({
  bookId,
  bookTitle,
  slug,
  coverUrl,
  withRead,
  chapters,
  index,
  show,
  onNext,
}: {
  bookId: string;
  bookTitle: string;
  slug: string;
  coverUrl: string | null;
  /** The name of the read the reader is in for this book. */
  withRead: string | null;
  chapters: readonly ReaderChapterRow[];
  index: number;
  /** The chapter's last lines are on screen. */
  show: boolean;
  onNext: (href: string) => void;
}) {
  const finish = useFinishChapter();
  const [done, setDone] = useState<number | null>(null);
  // The chapters the server says are finished, as of the last finish.
  const [read, setRead] = useState<ReadonlySet<string>>(new Set());
  const chapter = chapters[index];
  const finished = done === null ? null : chapters[done];
  const after = done === null ? null : chapters[done + 1];
  const count = chapters.filter((c) => read.has(c.id)).length;

  return (
    <>
      {show && chapter ? (
        <div className="fx-chapter-finish">
          <button
            type="button"
            className="cap-btn"
            data-variant="primary"
            // Not `disabled`, which drops focus: the dialog hands focus back to what had it.
            aria-disabled={finish.pending}
            onClick={() => {
              if (finish.pending) return;
              void finish.run({ bookId, chapterId: chapter.id }).then((saved) => {
                if (!saved) return;
                setRead(new Set(saved.finished));
                setDone(index);
              });
            }}
          >
            Finish {chapter.title}
          </button>
          <FormError error={finish.error} />
        </div>
      ) : null}

      {finished && count === chapters.length ? (
        <BookDone
          chapters={chapters}
          slug={slug}
          title={bookTitle}
          coverUrl={coverUrl}
          withRead={withRead}
          onClose={() => setDone(null)}
        />
      ) : finished ? (
        <FullDialog labelledBy="chapter-done" onClose={() => setDone(null)}>
          <h2 className="fx-head" data-size="poster" id="chapter-done">
            {finished.title.replace(/ (?=\S+$)/, "\u00a0")}, done.
          </h2>
          <p>
            {finished.minutes ? `${plural(finished.minutes, "minute")}. ` : ""}
            You have finished {count} of {plural(chapters.length, "chapter")} of {bookTitle}.
          </p>
          <ChapterBars
            chapters={chapters}
            read={read}
            label={`${count} of ${chapters.length} chapters read`}
          />
          <div className="fx-block fx-ink cap-stack" data-gap="4">
            {after ? (
              <>
                <h3 className="fx-head" data-size="block">
                  {after.minutes
                    ? `${after.title} is ${plural(after.minutes, "minute")}.`
                    : `${after.title} is next.`}
                </h3>
                <button
                  type="button"
                  className="cap-btn fx-wide"
                  data-variant="primary"
                  data-focus
                  onClick={(e) => {
                    closeDialog(e);
                    if (after.href) onNext(after.href);
                  }}
                >
                  Keep going
                </button>
              </>
            ) : null}
            <ButtonLink to="/today" className="fx-wide">
              That is enough for tonight
            </ButtonLink>
          </div>
        </FullDialog>
      ) : null}
    </>
  );
}

/** Closes the button's dialog, which hands focus back; taking an open dialog off the page would drop it. */
const closeDialog = (e: MouseEvent<HTMLElement>) => e.currentTarget.closest("dialog")?.close();

/** A whole screen over the reader: a native modal, so focus stays in it, Escape closes it, and no page turns behind. */
function FullDialog({
  labelledBy,
  onClose,
  children,
}: {
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector<HTMLElement>("[data-focus]")?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="fx-fox fx-chapter-done"
      aria-labelledby={labelledBy}
      onClose={onClose}
    >
      <div className="fx-wrap cap-stack" data-gap="6">
        <button type="button" className="fx-chapter-done-close" onClick={closeDialog}>
          Close
        </button>
        {children}
      </div>
      <TailTip />
    </dialog>
  );
}

/** Every chapter finished is the book's finish: the cover, what it took, and the two things to do next. */
function BookDone({
  chapters,
  slug,
  title,
  coverUrl,
  withRead,
  onClose,
}: {
  chapters: readonly ReaderChapterRow[];
  slug: string;
  title: string;
  coverUrl: string | null;
  withRead: string | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  /** The book's address, to copy by hand where the browser would not. */
  const [byHand, setByHand] = useState<string | null>(null);
  const minutes = chapters.reduce((sum, c) => sum + (c.minutes ?? 0), 0);
  const hours = Math.round(minutes / 60);
  async function share() {
    const url = `${window.location.origin}${bookHref(slug)}`;
    if (navigator.share) {
      // Closed by the reader is done; a share that failed goes on to the copy.
      const done = await navigator.share({ title, url }).then(
        () => true,
        (err: unknown) => (err as Error | undefined)?.name === "AbortError",
      );
      if (done) return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setByHand(url);
    }
  }
  return (
    <FullDialog labelledBy="book-done" onClose={onClose}>
      <h2 className="fx-head" data-size="poster" id="book-done">
        You finished the <Wordmark tone="white" label="Foxing" /> book.
      </h2>
      <div className="fx-book-done-cover">
        <CoverImage src={coverUrl} alt={title} fallbackLabel={title} sizes="260px" />
      </div>
      <dl className="fx-book-done-counts">
        <div className="fx-flip cap-stack" data-gap="1">
          <dt>{noun(chapters.length, "chapter")}</dt>
          <dd className="fx-head">{chapters.length}</dd>
        </div>
        {minutes >= 60 ? (
          <div className="fx-flip cap-stack" data-gap="1">
            <dt>{noun(hours, "hour")}</dt>
            <dd className="fx-head">{hours}</dd>
          </div>
        ) : null}
      </dl>
      {withRead ? <p>You read it with {withRead}.</p> : null}
      {/* A reader's own upload has no page anyone else can open. */}
      {opensInReader(slug) ? null : (
        <button
          type="button"
          className="cap-btn fx-wide"
          data-variant="ink"
          onClick={() => void share()}
        >
          {copied ? "Link copied" : "Share it"}
        </button>
      )}
      {byHand ? <p role="alert">The link was not copied. It is {byHand}</p> : null}
      <ButtonLink to="/books" className="fx-wide">
        Pick the next one
      </ButtonLink>
    </FullDialog>
  );
}
