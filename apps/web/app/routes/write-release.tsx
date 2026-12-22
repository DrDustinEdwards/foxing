import {
  useDeleteRelease,
  useImportRelease,
  usePutReleaseChapter,
  useRelease,
  useReleaseChapter,
  useUpdateRelease,
} from "@foxing/client";
import { createDb, releasesDomain } from "@foxing/core";
import type { BookChapter, ReleasePage, RightsBasis } from "@foxing/types";
import { useHydrated } from "capsomer/react/hooks";
import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { ChapterText, chapterTextHtml } from "~/components/chapter-text";
import { PageShell } from "~/components/page-shell";
import {
  AiAllowed,
  DetailsFields,
  Field,
  RightsFields,
  submitted,
  Tick,
} from "~/components/release-fields";
import { Container, FormError } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import { RIGHTS_BASIS_LABELS } from "~/lib/release-rights";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/write-release";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user } = await requireProfile(env, request);
  // Not found for anyone but the writer: core answers with a 404 DomainError.
  const release = await releasesDomain
    .getRelease(createDb(env.DB), user.id, params.id)
    .catch(() => null);
  if (!release) throw new Response("Not found", { status: 404 });
  return { release };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(`${loaderData?.release.book.title ?? "Book"} | Foxing`);
}

const day = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

export default function WriteRelease({ loaderData, params }: Route.ComponentProps) {
  const release = useRelease(params.id, loaderData.release).data;
  const withdrawn = release.withdrawnAt !== null;
  // null: no editor open; "new": a new chapter; else the chapter being changed.
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <div className="cap-stack" data-gap="2">
          <p className="cap-text" data-size="small" data-face="ui">
            <Link to="/write">Your books</Link>
          </p>
          <h1 className="cap-title" data-size="1">
            {release.book.title}
          </h1>
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            {release.book.author}
          </p>
        </div>

        {withdrawn ? (
          <p className="py-2 fx-club-new-text-2" role="status">
            This book was withdrawn on {day(release.withdrawnAt!)}. Readers who already had it keep
            their notes. It takes no new readers and can't be changed.
          </p>
        ) : null}

        <section className="cap-stack" data-gap="4">
          <h2 className="cap-title" data-size="2">
            Chapters
          </h2>
          {release.chapters.length === 0 ? (
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              None yet.
            </p>
          ) : (
            <ol className="divided">
              {release.chapters.map((c) => (
                <ChapterRow
                  key={c.id}
                  chapter={c}
                  open={editing === c.id}
                  locked={withdrawn}
                  onOpen={() => setEditing(editing === c.id ? null : c.id)}
                >
                  <ChapterEditor
                    releaseId={release.book.id}
                    chapter={c}
                    onDone={() => setEditing(null)}
                  />
                </ChapterRow>
              ))}
            </ol>
          )}

          {withdrawn ? null : editing === "new" ? (
            <ChapterEditor
              releaseId={release.book.id}
              chapter={null}
              onDone={() => setEditing(null)}
            />
          ) : (
            <div>
              <button type="button" className="cap-btn" onClick={() => setEditing("new")}>
                Add a chapter
              </button>
            </div>
          )}

          {!withdrawn && (release.chapters.length === 0 || release.importStatus) ? (
            <ImportEpub release={release} />
          ) : null}

          {release.chaptersReady > 0 ? (
            <p className="cap-text" data-size="small" data-face="ui">
              <a href={`/api/v1/releases/${release.book.id}/epub`} download>
                Download the EPUB
              </a>
            </p>
          ) : null}
        </section>

        {withdrawn ? null : (
          <>
            <DetailsForm release={release} />
            <RightsForm release={release} />
            <RemoveBook release={release} />
          </>
        )}
      </Container>
    </PageShell>
  );
}

function ChapterRow({
  chapter,
  open,
  locked,
  onOpen,
  children,
}: {
  chapter: BookChapter;
  open: boolean;
  locked: boolean;
  onOpen: () => void;
  children: React.ReactNode;
}) {
  return (
    <li className="cap-stack py-2" data-gap="3">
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
        {locked ? null : (
          <button type="button" className="cap-btn" data-size="sm" onClick={onOpen}>
            {open ? "Close" : "Edit"}
          </button>
        )}
      </div>
      {open ? children : null}
    </li>
  );
}

/** A new chapter (typed, or a Word file), or a stored one's text to change. */
function ChapterEditor({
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

  if (loading)
    return (
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {stored.error ? "Could not load this chapter." : "Loading..."}
      </p>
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
          className="cap-input py-2 fx-club-new-input"
        />
      </Field>
      <div className="cap-field">
        <span id={`${prefix}-content`} className="block fx-club-new-field">
          Text
        </span>
        <ChapterText box={box} labelId={`${prefix}-content`} html={stored.data?.html ?? ""} />
      </div>
      <Field id={`${prefix}-file`} label="Or a Word file">
        <input
          id={`${prefix}-file`}
          name="file"
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="fx-club-new-input"
        />
      </Field>
      <Tick name="ready" label="Ready for readers" checked={chapter?.status === "ready"} />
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

function ImportEpub({ release }: { release: ReleasePage }) {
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
      ) : release.chapters.length === 0 ? (
        <>
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            A finished book without DRM. Each entry in its contents becomes a chapter.
          </p>
          <input
            type="file"
            aria-label="EPUB file"
            accept=".epub,application/epub+zip"
            disabled={pending}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) void run({ id: release.book.id, file });
            }}
          />
        </>
      ) : null}
      {release.importStatus === "failed" ? (
        <FormError error={release.importProblem ?? "That file could not be read."} />
      ) : null}
      <FormError error={error} />
    </div>
  );
}

function DetailsForm({ release }: { release: ReleasePage }) {
  const hydrated = useHydrated();
  const { run, pending, error } = useUpdateRelease();
  const [saved, setSaved] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    const { text, ticked } = submitted(e);
    setSaved(false);
    const r = await run({
      id: release.book.id,
      title: text("title"),
      author: text("author"),
      description: text("description"),
      aiAllowed: ticked("aiAllowed"),
    });
    setSaved(!!r);
  }

  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="2">
        Details
      </h2>
      <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="4">
        <DetailsFields
          title={release.book.title}
          author={release.book.author}
          description={release.description ?? ""}
        />
        <AiAllowed checked={release.aiAllowed} />
        <FormError error={error} />
        <div className="cap-cluster" data-gap="3">
          <button type="submit" disabled={pending || !hydrated} className="cap-btn">
            {pending ? "Saving..." : "Save"}
          </button>
          {saved ? (
            <span className="cap-text" data-size="small" data-face="ui" role="status">
              Saved.
            </span>
          ) : null}
        </div>
      </form>
    </section>
  );
}

function RightsForm({ release }: { release: ReleasePage }) {
  const hydrated = useHydrated();
  const { run, pending, error } = useUpdateRelease();
  const [editing, setEditing] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    const { text } = submitted(e);
    const r = await run({
      id: release.book.id,
      rights: { basis: text("basis") as RightsBasis, statement: text("statement") },
    });
    if (r) setEditing(false);
  }

  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="2">
        Your right to share it
      </h2>
      {editing ? (
        <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="3">
          <RightsFields basis={release.rights.basis} statement={release.rights.statement} />
          <FormError error={error} />
          <div className="cap-cluster" data-gap="3">
            <button type="submit" disabled={pending || !hydrated} className="cap-btn">
              {pending ? "Saving..." : "Save"}
            </button>
            <button type="button" className="cap-btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="cap-text" data-face="ui">
            {RIGHTS_BASIS_LABELS[release.rights.basis]}
          </p>
          <p className="fx-club-detail-text">{release.rights.statement}</p>
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            Stated {day(release.rights.statedAt)}
          </p>
          <div>
            <button type="button" className="cap-btn" onClick={() => setEditing(true)}>
              Change
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function RemoveBook({ release }: { release: ReleasePage }) {
  const navigate = useNavigate();
  const { run, pending, error } = useDeleteRelease();
  const [asking, setAsking] = useState(false);

  async function remove() {
    const r = await run({ id: release.book.id });
    if (r && !r.withdrawn) void navigate("/write");
    if (r) setAsking(false);
  }

  return (
    <section className="cap-stack" data-gap="3">
      <h2 className="cap-title" data-size="2">
        Remove this book
      </h2>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        A book readers already have is withdrawn, not deleted: they keep their notes, and it takes
        no new readers. Otherwise it is deleted with its chapters.
      </p>
      <FormError error={error} />
      {asking ? (
        <div className="cap-cluster" data-gap="3">
          <button
            type="button"
            className="cap-btn"
            data-variant="danger"
            disabled={pending}
            onClick={() => void remove()}
          >
            {pending ? "Removing..." : "Remove for good"}
          </button>
          <button type="button" className="cap-btn" onClick={() => setAsking(false)}>
            Keep it
          </button>
        </div>
      ) : (
        <div>
          <button type="button" className="cap-btn" onClick={() => setAsking(true)}>
            Remove
          </button>
        </div>
      )}
    </section>
  );
}

export const handle = { hydrate: true };
