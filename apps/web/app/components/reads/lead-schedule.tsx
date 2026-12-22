// Which of the book's chapters are in the read, when each opens, and the intro a reader sees when it does. A chapter that has opened
// stays as it is; the server holds that rule and this screen only shows it.
import { useBookChapters, useSetSchedule, useUpdateReadChapter } from "@foxing/client";
import type { ReadChapterItem } from "@foxing/types";
import { useHydrated } from "capsomer/react/hooks";
import { Time } from "capsomer/react/time";
import { useState } from "react";
import type { LeaderPage } from "~/lib/reads.server";
import { FormError } from "../ui";

/** A moment as a datetime-local field holds it, on the browser's clock. */
function toField(at: number | null): string {
  if (at === null) return "";
  const d = new Date(at);
  const local = new Date(at - d.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}
const fromField = (value: string) => (value ? new Date(value).getTime() : null);

function IntroEditor({
  readId,
  chapterId,
  saved,
  onSaved,
}: {
  readId: string;
  chapterId: string;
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
        aria-label="Intro"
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

type Row = { chapterId: string; title: string; inRead: ReadChapterItem | undefined };

type Props = { page: LeaderPage; intros: Record<string, string> };

export function LeadSchedule({ page, intros }: Props) {
  const bookId = page.read.book?.id;
  if (!bookId) {
    return <p className="cap-text">Choose the read's book under Details, then set its chapters.</p>;
  }
  return <Chapters page={page} intros={intros} bookId={bookId} />;
}

function Chapters({ page, intros, bookId }: Props & { bookId: string }) {
  const { read, chapters, leading } = page;
  const hydrated = useHydrated();
  const book = useBookChapters(bookId);
  const schedule = useSetSchedule();
  // The leader's unsaved choices: chapter id to its date. Null until something is touched, so the list follows the server.
  const [edits, setEdits] = useState<Map<string, number | null> | null>(null);
  const [introFor, setIntroFor] = useState<string | null>(null);
  const [savedIntros, setSavedIntros] = useState(intros);

  const inRead = new Map(chapters.map((c) => [c.chapterId, c]));
  const facts = new Map(leading.chapters.map((c) => [c.chapterId, c]));
  // The whole book in its order; until that list arrives, the read's own chapters.
  const rows: Row[] = book.data
    ? book.data.chapters.map((c) => ({ chapterId: c.id, title: c.title, inRead: inRead.get(c.id) }))
    : chapters.map((c) => ({ chapterId: c.chapterId, title: c.title, inRead: c }));
  // A read with no chapters yet starts with the book's body chapters ticked.
  const fresh = chapters.length === 0 && book.data;
  const picked =
    edits ??
    new Map<string, number | null>(
      fresh
        ? book.data.chapters.filter((c) => c.isBody).map((c) => [c.id, null])
        : chapters.map((c) => [c.chapterId, c.opensAt]),
    );
  const change = (update: (next: Map<string, number | null>) => void) => {
    const next = new Map(picked);
    update(next);
    setEdits(next);
  };
  const ids = rows.map((r) => r.chapterId).filter((id) => picked.has(id));
  const over = read.state === "finished" || read.state === "cancelled"; // codespell:ignore

  async function save(byPace: boolean) {
    const input = byPace
      ? { chapterIds: ids }
      : { chapters: ids.map((chapterId) => ({ chapterId, opensAt: picked.get(chapterId)! })) };
    if (await schedule.run({ readId: read.id, ...input })) setEdits(null);
  }

  return (
    <div className="cap-stack" data-gap="5">
      <p className="cap-text" data-size="small" data-tone="muted">
        Tick the chapters in the read. Dates are on your clock; each reader sees them on theirs.
        {read.selfPaced ? " This read is self-paced, so every chapter opens with the first." : ""}
      </p>
      <ol className="cap-stack" data-gap="3">
        {rows.map(({ chapterId, title, inRead: saved }) => {
          const on = picked.has(chapterId);
          const fact = facts.get(chapterId);
          return (
            <li key={chapterId} className="cap-stack fx-lead-chapter" data-gap="2">
              <div className="cap-spread" data-gap="4" data-align="center">
                <label className="cap-text cap-cluster" data-gap="3">
                  <input
                    type="checkbox"
                    className="fx-club-new-input-2"
                    checked={on}
                    disabled={saved?.isOpen || over}
                    onChange={(e) =>
                      change((next) =>
                        e.target.checked ? next.set(chapterId, null) : next.delete(chapterId),
                      )
                    }
                  />
                  {title}
                </label>
                {saved?.isOpen ? (
                  <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                    Opened <Time at={saved.opensAt} format="date" empty="" />
                  </span>
                ) : on && hydrated && !read.selfPaced ? (
                  <input
                    type="datetime-local"
                    aria-label={`${title} opens`}
                    className="cap-input py-2 fx-lead-short"
                    disabled={over}
                    value={toField(picked.get(chapterId) ?? null)}
                    onChange={(e) =>
                      change((next) => next.set(chapterId, fromField(e.target.value)))
                    }
                  />
                ) : on && saved?.opensAt ? (
                  <Time at={saved.opensAt} format="exact" />
                ) : null}
              </div>
              {saved ? (
                <div className="cap-cluster" data-gap="4">
                  <button
                    type="button"
                    className="cap-btn"
                    data-variant="link"
                    aria-expanded={introFor === chapterId}
                    onClick={() => setIntroFor(introFor === chapterId ? null : chapterId)}
                  >
                    {savedIntros[chapterId] ? "Edit intro" : "Write intro"}
                  </button>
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
              {introFor === chapterId ? (
                <IntroEditor
                  readId={read.id}
                  chapterId={chapterId}
                  saved={savedIntros[chapterId] ?? ""}
                  onSaved={(intro) => setSavedIntros({ ...savedIntros, [chapterId]: intro })}
                />
              ) : null}
            </li>
          );
        })}
      </ol>
      {over ? null : (
        <div className="cap-cluster" data-gap="3">
          <button
            type="button"
            className="cap-btn"
            data-variant="primary"
            disabled={schedule.pending || !hydrated}
            onClick={() => void save(false)}
          >
            {schedule.pending ? "Saving..." : "Save the schedule"}
          </button>
          {read.selfPaced ? null : (
            <button
              type="button"
              className="cap-btn"
              disabled={schedule.pending || !hydrated || !read.startsOn}
              title={read.startsOn ? undefined : "Set the first day under Details"}
              onClick={() => void save(true)}
            >
              Set the dates from the pace
            </button>
          )}
        </div>
      )}
      <FormError error={schedule.error} />
    </div>
  );
}
