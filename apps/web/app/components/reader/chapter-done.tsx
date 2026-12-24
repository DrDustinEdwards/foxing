// The chapter as the reader reads it: how long is left of it, the button that finishes it at its last lines, and
// what finishing it looks like.
import { plural } from "@drdustinedwards/site-helpers/text";
import { useFinishChapter } from "@foxing/client";
import { ButtonLink } from "capsomer/react/link";
import { useState } from "react";
import { ChapterBars } from "~/components/chapter-bars";
import { CoverImage } from "~/components/cover-image";
import { FormError } from "~/components/ui";

export type ReaderChapterRow = {
  id: string;
  href: string | null;
  title: string;
  minutes: number | null;
};

/** The one chapter that is the whole of the file on screen; none where the file holds several or is not a chapter. */
export function chapterAt(chapters: readonly ReaderChapterRow[], href: string | undefined) {
  if (!href) return -1;
  const file = (h: string | null) => h?.split("#")[0].split("/").pop();
  const hits = chapters.flatMap((c, i) => (file(c.href) === file(href) ? [i] : []));
  return hits.length === 1 ? hits[0] : -1;
}

/** "5 minutes left in this chapter", over a bar of how far into it the page is. */
export function ChapterLeft({
  minutes,
  progression,
}: {
  minutes: number | null;
  progression: number;
}) {
  if (!minutes) return null;
  const left = Math.max(1, Math.ceil(minutes * (1 - progression)));
  return (
    <div className="fx-chapter-left">
      <progress className="fx-progress" max={1} value={progression} aria-hidden />
      <span>{plural(left, "minute")} left in this chapter</span>
    </div>
  );
}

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
  const chapter = chapters[index];
  const next = chapters[index + 1];
  const finished = done === null ? null : chapters[done];
  const after = done === null ? null : chapters[done + 1];

  return (
    <>
      {show && chapter ? (
        <div className="fx-chapter-finish">
          {next?.minutes ? (
            <p>
              Next is {next.title}. It is {plural(next.minutes, "minute")}.
            </p>
          ) : null}
          <button
            type="button"
            className="cap-btn"
            data-variant="ink"
            disabled={finish.pending}
            onClick={async () => {
              if (await finish.run({ bookId, chapterId: chapter.id })) setDone(index);
            }}
          >
            Finish {chapter.title}
          </button>
          <FormError error={finish.error} />
        </div>
      ) : null}

      {finished && !after ? (
        <BookDone
          chapters={chapters}
          slug={slug}
          title={bookTitle}
          coverUrl={coverUrl}
          withRead={withRead}
          onClose={() => setDone(null)}
        />
      ) : finished ? (
        <div
          className="fx-fox fx-chapter-done"
          role="dialog"
          aria-modal="true"
          aria-labelledby="chapter-done"
        >
          <div className="fx-wrap cap-stack" data-gap="6">
            <button type="button" className="fx-chapter-done-close" onClick={() => setDone(null)}>
              Close
            </button>
            <h2 className="fx-head" data-size="poster" id="chapter-done">
              {finished.title}, done.
            </h2>
            <p>
              {finished.minutes ? `${plural(finished.minutes, "minute")}. ` : ""}
              You are {plural(done! + 1, "chapter")} into {bookTitle}.
            </p>
            <ChapterBars
              chapters={chapters}
              read={done! + 1}
              label={`${done! + 1} of ${chapters.length} chapters read`}
            />
            <div className="fx-block fx-ink cap-stack" data-gap="4">
              <h3 className="fx-head" data-size="block">
                {after?.minutes
                  ? `${after.title} is ${plural(after.minutes, "minute")}.`
                  : `${after?.title} is next.`}
              </h3>
              <button
                type="button"
                className="cap-btn fx-wide"
                data-variant="primary"
                autoFocus
                onClick={() => {
                  setDone(null);
                  if (after?.href) onNext(after.href);
                }}
              >
                Keep going
              </button>
              <ButtonLink to="/today" className="fx-wide">
                That is enough for tonight
              </ButtonLink>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

/** The last chapter's finish is the book's: the cover, what it took, and the two things to do next. */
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
  const minutes = chapters.reduce((sum, c) => sum + (c.minutes ?? 0), 0);
  async function share() {
    const url = `${window.location.origin}/books/${slug}`;
    if (navigator.share) return navigator.share({ title, url }).catch(() => {});
    await navigator.clipboard.writeText(url);
    setCopied(true);
  }
  return (
    <div
      className="fx-fox fx-chapter-done"
      role="dialog"
      aria-modal="true"
      aria-labelledby="book-done"
    >
      <div className="fx-wrap cap-stack" data-gap="6">
        <button type="button" className="fx-chapter-done-close" onClick={onClose}>
          Close
        </button>
        <h2 className="fx-head" data-size="poster" id="book-done">
          You finished the foxing book.
        </h2>
        <div className="fx-book-done-cover">
          <CoverImage src={coverUrl} alt={title} fallbackLabel={title} sizes="260px" />
        </div>
        <dl className="fx-book-done-counts">
          <div className="fx-flip cap-stack" data-gap="1">
            <dt>chapters</dt>
            <dd className="fx-head">{chapters.length}</dd>
          </div>
          {minutes >= 60 ? (
            <div className="fx-flip cap-stack" data-gap="1">
              <dt>hours</dt>
              <dd className="fx-head">{Math.round(minutes / 60)}</dd>
            </div>
          ) : null}
        </dl>
        {withRead ? <p>You read it with {withRead}.</p> : null}
        <button type="button" className="cap-btn fx-wide" data-variant="ink" onClick={share}>
          {copied ? "Link copied" : "Share it"}
        </button>
        <ButtonLink to="/books" className="fx-wide">
          Pick the next one
        </ButtonLink>
      </div>
    </div>
  );
}
