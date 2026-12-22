// Which of the book's chapters are in the read, when each opens, and the intro a reader sees when it does. A chapter that has opened
// stays as it is; the server holds that rule and this screen only shows it.
import { useUpdateReadChapter } from "@foxing/client";
import { type LeaderPage, useScheduleDraft } from "@foxing/client/lead";
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { useHydrated, useNow } from "capsomer/react/hooks";
import { Time } from "capsomer/react/time";
import { lazy, Suspense, useState } from "react";
import { FormError } from "../ui";
import { must } from "~/lib/read-form";

const LeadQuestions = lazy(() => import("./lead-questions"));

/** A moment as a datetime-local field holds it, on the browser's clock. */
function toField(at: number | null): string {
  if (at === null) return "";
  return new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function IntroEditor({
  readId,
  chapterId,
  title,
  saved,
  onSaved,
}: {
  readId: string;
  chapterId: string;
  title: string;
  saved: string;
  onSaved: (intro: string) => void;
}) {
  const update = useUpdateReadChapter();
  const [done, setDone] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setDone(false);
    const intro = String(new FormData(e.currentTarget).get("intro") ?? "").trim();
    const answer = await update.run({ readId, chapterId, intro: intro || null });
    if (!answer) return;
    onSaved(answer.intro ?? "");
    setDone(true);
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="2">
      <textarea
        name="intro"
        rows={5}
        maxLength={5000}
        defaultValue={saved}
        aria-label={`Intro to ${title}`}
        placeholder="What to look for in this chapter. Readers see it when the chapter opens."
        className="cap-input py-2 fx-club-new-input"
      />
      <div className="cap-cluster" data-gap="3">
        <button type="submit" className="cap-btn" disabled={update.pending}>
          {update.pending ? "Saving..." : "Save intro"}
        </button>
        {done ? (
          <span className="cap-text" data-size="small" data-tone="dim" role="status">
            Saved.
          </span>
        ) : null}
      </div>
      <FormError error={update.error} />
    </form>
  );
}

type Props = { page: LeaderPage; intros: Record<string, string>; isLeader: boolean };

export function LeadSchedule(props: Props) {
  const bookId = props.page.read.book?.id;
  if (!bookId) {
    return <p className="cap-text">Choose the read's book under Details, then set its chapters.</p>;
  }
  // A new book is a new list: nothing ticked or typed for the old one carries over.
  return <Chapters key={bookId} {...props} bookId={bookId} />;
}

function Chapters({ page, intros, isLeader, bookId }: Props & { bookId: string }) {
  const { read } = page;
  const hydrated = useHydrated();
  const repace = useConfirmAction<true>();
  const draft = useScheduleDraft({
    page,
    bookId,
    now: useNow(60_000),
    intros,
    toText: toField,
    fromText: (text) => (text ? new Date(text).getTime() : null),
    dateProblem: "One of the dates is not a date. Check them and save again.",
  });
  const { book, rows, over, undated, saved, savedIntros, save, change } = draft;
  const busy = draft.busy || !hydrated;
  const [asking, setAsking] = useState<string | null>(null);
  // Questions are drafted from the chapter's text, which Foxing holds only for a classic.
  const canDraft = read.bookKind === "classic";

  return (
    <div className="cap-stack" data-gap="5">
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      <p className="cap-text" data-size="small" data-tone="muted">
        Tick the chapters in the read.{" "}
        {read.selfPaced
          ? "This read is self-paced: every chapter is open from the day it is published."
          : "Dates are on your clock; each reader sees them on theirs."}
      </p>
      {book.isError ? (
        <FormError error="The book's chapters did not load. Reload the page." />
      ) : null}
      {book.isPending ? (
        <p className="cap-text" data-tone="dim" role="status">
          Loading the book's chapters...
        </p>
      ) : null}
      <ol className="cap-stack" data-gap="3">
        {rows.map(({ id, title, was, opened, on, at, fact, introOpen }) => {
          return (
            <li key={id} className="cap-stack fx-lead-chapter" data-gap="2">
              <div className="cap-spread" data-gap="4" data-align="center">
                <label className="cap-text cap-cluster" data-gap="3">
                  <input
                    type="checkbox"
                    className="fx-club-new-input-2"
                    checked={on}
                    disabled={opened || over || busy}
                    onChange={(e) => change(id, { on: e.target.checked })}
                  />
                  {title}
                </label>
                {opened ? (
                  <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                    Opened <Time at={was?.opensAt} format="exact" empty="" />
                  </span>
                ) : on && !read.selfPaced ? (
                  <input
                    type="datetime-local"
                    max="9999-12-31T23:59"
                    aria-label={`${title} opens`}
                    className="cap-input py-2 fx-lead-short"
                    disabled={over || busy}
                    value={at}
                    onChange={(e) => change(id, { at: e.target.value })}
                  />
                ) : null}
              </div>
              {was && !on && savedIntros[id] ? (
                <p className="cap-text" data-size="small" data-tone="crit" data-face="ui">
                  Its intro is deleted when you save.
                </p>
              ) : null}
              {was ? (
                <div className="cap-cluster" data-gap="4">
                  <button
                    type="button"
                    className="cap-btn"
                    data-variant="link"
                    aria-expanded={introOpen}
                    aria-label={`${savedIntros[id] ? "Edit" : "Write"} the intro to ${title}`}
                    onClick={() => draft.toggleIntro(id)}
                  >
                    {savedIntros[id] ? "Edit intro" : "Write intro"}
                  </button>
                  {canDraft && fact?.isReady !== false ? (
                    <button
                      type="button"
                      className="cap-btn"
                      data-variant="link"
                      aria-expanded={asking === id}
                      aria-label={`Draft questions for ${title}`}
                      onClick={() => setAsking(asking === id ? null : id)}
                    >
                      Draft questions
                    </button>
                  ) : null}
                  {fact && !fact.isReady ? (
                    <span className="cap-text" data-size="small" data-tone="crit" data-face="ui">
                      Its text is not ready: it opens when it is.
                    </span>
                  ) : null}
                  {fact?.finishedCount ? (
                    <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                      {fact.finishedCount} finished
                    </span>
                  ) : null}
                </div>
              ) : null}
              {introOpen ? (
                <IntroEditor
                  readId={read.id}
                  chapterId={id}
                  title={title}
                  saved={savedIntros[id] ?? ""}
                  onSaved={(intro) => draft.introSaved(id, intro)}
                />
              ) : null}
              {asking === id ? (
                <Suspense fallback={<p className="cap-text">Opening…</p>}>
                  <LeadQuestions readId={read.id} bookId={bookId} chapterId={id} title={title} />
                </Suspense>
              ) : null}
            </li>
          );
        })}
      </ol>
      {undated > 0 ? (
        <p className="cap-text" data-size="small" data-tone="crit" data-face="ui">
          {undated} {undated === 1 ? "chapter has" : "chapters have"} no date and will not open
          until {undated === 1 ? "it has" : "they have"} one.
        </p>
      ) : null}
      {over ? null : (
        <div className="cap-cluster" data-gap="3" data-align="center">
          <button
            type="button"
            className="cap-btn"
            data-variant="primary"
            disabled={busy}
            onClick={() => void save(false)}
          >
            {draft.saving ? "Saving..." : "Save the schedule"}
          </button>
          {read.selfPaced ? null : (
            <button
              type="button"
              className="cap-btn"
              disabled={busy || !read.startsOn}
              aria-describedby="pace-help"
              onClick={(e) =>
                read.publishedAt ? repace.ask(true, e.currentTarget) : void save(true)
              }
            >
              Set the dates from the pace
            </button>
          )}
          {saved ? (
            <span className="cap-text" data-size="small" data-tone="dim" role="status">
              Saved.
            </span>
          ) : null}
        </div>
      )}
      {read.selfPaced || read.startsOn || over ? null : (
        <p id="pace-help" className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {isLeader
            ? "To set dates from the pace, give the read its first day under Details."
            : "The leader has not given the read its first day yet, so dates are set by hand."}
        </p>
      )}
      <FormError error={draft.problem} />
      <ConfirmDialog
        open={repace.subject !== null}
        title="Set every date again from the pace?"
        body={[
          "Every chapter that has not opened gets a new date, counted from the read's first day.",
          "Dates you set by hand, and a pause, are replaced. A chapter whose new date has passed opens at once.",
        ]}
        action="Set the dates"
        cancelLabel="Keep the dates"
        perform={async () => must(await save(true))}
        {...repace.props}
      />
    </div>
  );
}
