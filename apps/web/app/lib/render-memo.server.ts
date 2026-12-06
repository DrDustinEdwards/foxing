// A render stored for the next cache miss. A public page is stored at the edge, but each data center keeps its own copy, so
// a page nobody has read there yet renders again, and rendering Markdown is most of what a miss costs. Here the first render
// is stored in D1 and every later miss reads it.
//
// It is exactly as fresh as the edge copy: the Renderer's purge (workers/app.ts) calls markRenderMemoPurged, so any write that
// drops the stored pages (a Journal edit, a media change, a rename) drops these renders too. The key holds Prelum's
// RENDER_VERSION, the Worker's deployed version (this site's own render code) and a hash of the source.
import { RENDER_VERSION } from "@drdustinedwards/site-helpers/render/nomath";
import { errorMessage, logEvent } from "@dustinedwards/site-runtime/log";
import { renderMemoRepo, type Db } from "@foxing/core";
import { waitUntil } from "cloudflare:workers";

/** One write in this many also prunes old rows. */
const PRUNE_ONE_IN = 200;

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function failed(step: "read" | "write", error: unknown): void {
  logEvent("render_memo_failed", { step, error: errorMessage(error) }, { level: "warn" });
}

/**
 * `render()`'s HTML for `source`, from the stored copy when there is one. A store that fails to read or write costs only the
 * saved time: the page still renders.
 * @param scope names what is rendered, so two kinds of text with the same words do not share a row
 * @param version the deployed Worker's version id (`env.CF_VERSION_METADATA.id`): a deploy may change this site's render code
 */
export async function memoRender(
  db: Db,
  scope: string,
  source: string,
  version: string,
  render: () => Promise<string>,
): Promise<string> {
  const key = `${RENDER_VERSION}:${version}:${scope}:${await sha256Hex(source)}`;
  try {
    const stored = await renderMemoRepo.getRenderMemo(db, key);
    if (stored !== null) {
      logEvent("render_memo", { scope, hit: true });
      return stored;
    }
  } catch (error) {
    failed("read", error);
  }
  const started = Date.now();
  const html = await render();
  logEvent("render_memo", { scope, hit: false, renderMs: Date.now() - started });
  waitUntil(
    (async () => {
      try {
        await renderMemoRepo.putRenderMemo(db, key, html, started);
        if (Math.random() * PRUNE_ONE_IN < 1) await renderMemoRepo.pruneRenderMemo(db, Date.now());
      } catch (error) {
        failed("write", error);
      }
    })(),
  );
  return html;
}
