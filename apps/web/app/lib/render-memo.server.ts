// A render stored for the next cache miss. A public page is stored at the edge, but each data center keeps its own copy, so
// a page nobody has read there yet renders again, and rendering Markdown is most of what a miss costs. Here the first render
// is stored in D1 and every later miss reads it. The key holds Prelum's RENDER_VERSION and a hash of the source, so an edit or
// an upgrade reads nothing stale; renderMemoRepo's age limit bounds what an image's new size could leave behind.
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
 */
export async function memoRender(
  db: Db,
  scope: string,
  source: string,
  render: () => Promise<string>,
): Promise<string> {
  const key = `${RENDER_VERSION}:${scope}:${await sha256Hex(source)}`;
  try {
    const stored = await renderMemoRepo.getRenderMemo(db, key, Date.now());
    if (stored !== null) return stored;
  } catch (error) {
    failed("read", error);
  }
  const html = await render();
  waitUntil(
    (async () => {
      try {
        const now = Date.now();
        await renderMemoRepo.putRenderMemo(db, key, html, now);
        if (Math.random() * PRUNE_ONE_IN < 1) await renderMemoRepo.pruneRenderMemo(db, now);
      } catch (error) {
        failed("write", error);
      }
    })(),
  );
  return html;
}
