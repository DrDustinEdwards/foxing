// Opens a reader's own DRM-free EPUB or Kindle book and unpacks it into the files the reader draws from, wherever those are kept:
// R2 for an upload (uploads.ts), the reader's own computer for the Chrome extension. Nothing here needs a server.
import { explodeEpub, readEntryText, type ExplodeResult, type PutFile } from "./epub-explode";
import { isKindle, openKindle } from "./kindle";
import { BookFileError, DRM, openZip, type Zip, type ZipSource } from "./zip";

export { ORIGINAL_FILE, type ExplodeResult, type PutFile } from "./epub-explode";
export { BookFileError, UNREADABLE, type ZipSource } from "./zip";

const MB = 1024 * 1024;
const UNPACK_LIMITS = { files: 5000, fileBytes: 50 * MB, totalBytes: 200 * MB };

// Font obfuscation is the only encryption an open EPUB uses; any other algorithm is a DRM scheme, which Foxing never opens.
const FONT_ALGORITHMS = new Set([
  "http://www.idpf.org/2008/embedding",
  "http://ns.adobe.com/pdf/enc#RC",
]);

export async function refuseDrm(zip: Zip): Promise<void> {
  const encryption = (await readEntryText(zip, "META-INF/encryption.xml")) ?? "";
  const algorithms = [...encryption.matchAll(/Algorithm\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]);
  if (algorithms.some((a) => !FONT_ALGORITHMS.has(a)) || zip.entries.has("META-INF/rights.xml"))
    throw new BookFileError(DRM);
}

/** Unpacks the stored file through `put`, one file at a time. Throws a BookFileError, in words for the reader, for a file Foxing does not open. */
export async function unpackBook(source: ZipSource, put: PutFile): Promise<ExplodeResult> {
  const kindle = await isKindle(source);
  const zip = kindle
    ? await openKindle(source, UNPACK_LIMITS)
    : await openZip(source, UNPACK_LIMITS);
  if (!kindle) await refuseDrm(zip);
  return explodeEpub(zip, put);
}
