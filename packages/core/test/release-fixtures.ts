import { epubStream } from "../src/domain/book-file";
import { releaseEpubFiles, type ReleaseBookMeta } from "../src/domain/release-epub";

export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==",
  "base64",
);

/** The packed book as bytes, from chapters and resources held in memory. */
export async function compileEpub(
  meta: ReleaseBookMeta,
  chapters: { id: string; title: string; isBody: boolean; document: string | null }[],
  resources: { path: string; type: string; bytes: Uint8Array | null }[],
  coverPath?: string | null,
): Promise<Uint8Array> {
  const files = releaseEpubFiles(
    meta,
    chapters.map((c) => ({ ...c, read: async () => c.document })),
    resources.map((r) => ({
      ...r,
      open: async () =>
        r.bytes &&
        (new Blob([r.bytes as Uint8Array<ArrayBuffer>]).stream() as ReadableStream<Uint8Array>),
    })),
    coverPath,
  );
  return new Uint8Array(await new Response(epubStream(files)).arrayBuffer());
}
