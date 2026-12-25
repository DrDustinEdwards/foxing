// A writer's chapters on the book's own screen: each one's row and editor, and the EPUB a finished book comes in from.
import {
  useImportRelease,
  usePutReleaseChapter,
  useReleaseChapter,
  useSetBookChapters,
} from "@foxing/client";
import type { BookChapter, ReleasePage } from "@foxing/types";
import { useHydrated } from "capsomer/react/hooks";
import { useRef, useState } from "react";
import { ChapterText, chapterTextHtml } from "~/components/chapter-text";
import { FileButton } from "~/components/file-button";
import { Check, Field } from "~/components/form-fields";
import { RemoveButton } from "~/components/remove-button";
import { Swap } from "~/components/swap";
import { FormError, Status } from "~/components/ui";

export function ChapterRow({
  releaseId,
  chapters,
  at,
  locked,
}: {
  releaseId: string;
  /** The book's whole list, and which of it this row is. */
  chapters: BookChapter[];
  at: number;
  locked: boolean;
}) {
  const chapter = chapters[at];
  const [open, setOpen] = useState(false);
  const [moved, setMoved] = useState(false);
  const { run, pending, error } = useSetBookChapters();
  const others = chapters.filter((c) => c.id !== chapter.id);
  const keep = (list: BookChapter[], remove?: string) =>
    run({ bookId: releaseId, chapters: list.map(({ id, title }) => ({ id, title })), remove });
  const move = (step: 1 | -1) => (
    <button
      type="button"
      className="cap-btn"
      data-size="sm"
      disabled={pending}
      onClick={() =>
        void keep([...others.slice(0, at + step), chapter, ...others.slice(at + step)]).then(
          (done) => setMoved(!!done),
        )
      }
    >
      {step < 0 ? "Move up" : "Move down"}
      <span className="cap-sr-only"> {chapter.title}</span>
    </button>
  );
  // The editor takes the row's buttons away and gives them back: `Swap` moves the focus with them.
  return (
    <Swap as="li" step={open} className="cap-stack py-2" data-gap="3">
      <div className="cap-cluster" data-gap="3">
        <span className="cap-text" data-face="ui">
          {chapter.title}
        </span>
        <span className={chapter.status === "ready" ? "badge badge-ok" : "badge badge-quiet"}>
          {chapter.status === "ready" ? "Ready" : "Draft"}
        </span>
        {chapter.contentVersion > 1 ? (
          <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            Version {chapter.contentVersion}
          </span>
        ) : null}
        {/* Open, only the editor's own Save and Cancel close it, so typing is not lost by a stray press here. */}
        {locked || open ? null : (
          <>
            <button type="button" className="cap-btn" data-size="sm" onClick={() => setOpen(true)}>
              Edit
            </button>
            {at > 0 ? move(-1) : null}
            {at < others.length ? move(1) : null}
            <RemoveButton
              title={`Remove ${chapter.title}?`}
              body="Its text is deleted. This cannot be undone."
              className="cap-btn"
              data-size="sm"
              disabled={pending}
              remove={() => keep(others, chapter.id)}
            />
          </>
        )}
      </div>
      <Status>{moved ? `${chapter.title} is now number ${at + 1}.` : null}</Status>
      <FormError error={error} />
      {open ? (
        <ChapterEditor releaseId={releaseId} chapter={chapter} onDone={() => setOpen(false)} />
      ) : null}
    </Swap>
  );
}

/** A new chapter (typed, or a Word file), or a stored one's text to change. */
export function ChapterEditor({
  releaseId,
  chapter,
  onDone,
}: {
  releaseId: string;
  chapter: BookChapter | null;
  onDone: () => void;
}) {
  const hydrated = useHydrated();
  // A chapter typed into the list but with no text yet has no file to load.
  const stored = useReleaseChapter(releaseId, chapter?.href ? chapter.id : null);
  const { run, pending, error } = usePutReleaseChapter();
  const box = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(false);
  // The text kept from an earlier look is not shown: the editor waits for this version's.
  const loading = !!chapter?.href && stored.data?.chapter.contentVersion !== chapter.contentVersion;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const fields = {
      id: releaseId,
      chapterId: chapter?.id,
      title: String(form.get("title") ?? "").trim(),
      status: form.get("ready") === "on" ? ("ready" as const) : ("draft" as const),
    };
    const file = form.get("file");
    const hasFile = file instanceof File && file.size > 0;
    const content = hasFile || !box.current ? null : chapterTextHtml(box.current);
    setEmpty(!hasFile && content === null);
    if (!hasFile && content === null) return;
    const saved = hasFile
      ? await run({ ...fields, file })
      : await run({ ...fields, format: "html", content: content! });
    if (saved) onDone();
  }

  // A text that has not come, or will not, still has a way out.
  if (loading)
    return (
      <div className="cap-stack" data-gap="3">
        <Status>{stored.error ? null : "Loading..."}</Status>
        <FormError error={stored.error ? "Could not load this chapter." : null} />
        <div className="cap-cluster" data-gap="3">
          {stored.error ? (
            <button type="button" className="cap-btn" onClick={() => void stored.refetch()}>
              Try again
            </button>
          ) : null}
          <button type="button" className="cap-btn" onClick={onDone}>
            Cancel
          </button>
        </div>
      </div>
    );

  const prefix = chapter?.id ?? "new";
  return (
    <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="4">
      <Field id={`${prefix}-title`} label="Title">
        <input
          id={`${prefix}-title`}
          name="title"
          required
          maxLength={200}
          defaultValue={chapter?.title ?? ""}
          className="cap-input py-2 fx-full"
        />
      </Field>
      <div className="cap-field">
        <span id={`${prefix}-content`} className="block fx-field-label">
          Text
        </span>
        <ChapterText box={box} labelId={`${prefix}-content`} html={stored.data?.html ?? ""} />
      </div>
      <Field id={`${prefix}-file`} label="Or a Word file, which replaces the text">
        <input
          id={`${prefix}-file`}
          name="file"
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="fx-full"
        />
      </Field>
      <Check name="ready" label="Ready for readers" on={chapter?.status === "ready"} />
      <FormError error={empty ? "Write the chapter or choose a Word file." : error} />
      <div className="cap-cluster" data-gap="3">
        <button
          type="submit"
          disabled={pending || !hydrated}
          className="cap-btn"
          data-variant="primary"
        >
          {pending ? "Saving..." : "Save"}
        </button>
        <button type="button" className="cap-btn" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function ImportEpub({ release }: { release: ReleasePage }) {
  const { run, pending, error } = useImportRelease();
  const preparing = release.importStatus === "preparing";

  return (
    <div className="cap-stack" data-gap="3">
      <h3 className="cap-title" data-size="3">
        Bring in an EPUB
      </h3>
      {preparing ? (
        <p className="cap-text" data-size="small" data-face="ui" role="status">
          Reading your file. This page updates when the chapters are in.
        </p>
      ) : (
        <>
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            A finished book without DRM. Each entry in its contents becomes a chapter.
          </p>
          <div>
            <FileButton
              accept=".epub,application/epub+zip"
              pending={pending}
              onFile={(file) => void run({ id: release.book.id, file })}
            >
              {pending ? "Uploading..." : "Choose an EPUB"}
            </FileButton>
          </div>
        </>
      )}
      {release.importStatus === "failed" ? (
        <FormError error={release.importProblem ?? "That file could not be read."} />
      ) : null}
      <FormError error={error} />
    </div>
  );
}
