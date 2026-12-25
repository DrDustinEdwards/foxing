import { type Browser, type Frame, type Locator, type Page, expect, test } from "@playwright/test";
import { readerPosition } from "../helpers";
import { ensureRead, SLUG } from "./shared-read";

// The three-reader gate on shared notes. Three real browser sessions, each its own account's:
//   A leads a read of the book and shares a highlight with it through the visible "Share with my read" control
//   B holds a seat, sees A's highlight in the reader and answers it in the popover
//   C holds no seat and never sees the highlight in any layer, nor the answer
// "C never sees it" is the hard gate.
// A paragraph of real prose rather than a heading, a byline or a one-line title.
const MIN_WORDS = 8;

// Where a reader taps a passage: on its first line, across the middle of the page. Readium
// turns the page for a click in the outer quarter of either side that no highlight
// consumes, so a tap near the left edge that lands before a layer is drawn goes back a
// page instead of reaching the passage.
const TAP_LINE = 8;
type Passage = { frame: Frame; index: number; text: string; tap: { x: number; y: number } };
type FrameParagraph = {
  index: number;
  text: string;
  marked: boolean;
  tap: { x: number; y: number };
  points: [number, number][] | null;
};

// Every paragraph of a content frame, run inside the frame. `marked`: a highlight range
// touches it (the reader draws highlights with the CSS Custom Highlight API, so a drawn
// decoration is a range in CSS.highlights). `points`: set only when the paragraph lies
// wholly on the frame's shown page and the frame hit-tests its center and its tap point
// to it, the same check a real click makes.
function frameParagraphs(line: number): FrameParagraph[] {
  const ranges = Array.from(CSS.highlights?.values() ?? []).flatMap((h) => Array.from(h));
  return Array.from(document.querySelectorAll("p")).map((p, index) => {
    const marked = ranges.some((r) => {
      const range = document.createRange();
      range.setStart(r.startContainer, r.startOffset);
      range.setEnd(r.endContainer, r.endOffset);
      return range.intersectsNode(p);
    });
    const r = p.getBoundingClientRect();
    const inside =
      r.width > 0 &&
      r.left >= 0 &&
      r.top >= 0 &&
      r.right <= window.innerWidth &&
      r.bottom <= window.innerHeight;
    const points: [number, number][] = [
      [r.left + r.width / 2, r.top + r.height / 2],
      [r.left + r.width / 2, r.top + Math.min(line, r.height / 2)],
    ];
    const hit = inside && points.every(([x, y]) => p.contains(document.elementFromPoint(x, y)));
    return {
      index,
      text: (p.textContent ?? "").replace(/\s+/g, " ").trim(),
      marked,
      tap: { x: r.width / 2, y: Math.min(line, r.height / 2) },
      points: hit ? points : null,
    };
  });
}

// The shown page has landed: the frame on top at the center of the reading column is
// fully faded in (Readium keeps a pool of frames and fades the shown one in) and holds text.
async function waitForShownPage(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const box = document.querySelector('[data-testid="reader-container"]');
          if (!box) return false;
          const r = box.getBoundingClientRect();
          const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          if (!(el instanceof HTMLIFrameElement)) return false;
          for (let n: Element | null = el; n; n = n.parentElement) {
            if (getComputedStyle(n).opacity !== "1") return false;
          }
          return (el.contentDocument?.body?.innerText.trim().length ?? 0) > 0;
        }),
      { message: "the reader never showed a page", timeout: 30_000 },
    )
    .toBe(true);
}

// Turn the page with the visible Next page control and wait for the turn to land.
async function turnPage(page: Page): Promise<void> {
  const from = await readerPosition(page);
  await page.getByRole("button", { name: "Next page" }).click();
  await expect
    .poll(() => readerPosition(page), { message: "the page turn never landed" })
    .not.toBe(from);
  await waitForShownPage(page);
}

// Find a paragraph lying wholly on the page the reader is showing: the first one of real
// prose, or the one whose text is `text`. Readium keeps a pool of resource frames
// (prev/current/next) and paginates each with CSS columns, so a paragraph can sit in a
// frame that is not the one shown, or on another page of the shown frame. Turns pages
// with the visible Next page control until one is found.
async function findParagraph(page: Page, text?: string, unmarked = false): Promise<Passage> {
  await waitForShownPage(page);
  for (let turn = 0; turn < 8; turn++) {
    const hit = await paragraphOnTop(page, text, unmarked);
    if (hit) return hit;
    await turnPage(page);
  }
  throw new Error(
    text
      ? `the shared passage never showed on this reader's page: "${text.slice(0, 60)}"`
      : "no paragraph of prose on the reader's first pages",
  );
}

async function paragraphOnTop(
  page: Page,
  text: string | undefined,
  unmarked: boolean,
): Promise<Passage | null> {
  for (const handle of await page.locator("iframe").elementHandles()) {
    const frame = await handle.contentFrame();
    if (!frame?.url().startsWith("blob:")) continue;
    const paragraphs = await frame.evaluate(frameParagraphs, TAP_LINE).catch(() => []);
    for (const c of paragraphs) {
      if (!c.points) continue;
      if (text ? c.text !== text : c.text.split(" ").length < MIN_WORDS) continue;
      if (unmarked && c.marked) continue;
      const onTop = await handle.evaluate((node, points) => {
        const el = node as HTMLElement;
        const r = el.getBoundingClientRect();
        const scale = r.width / (el.offsetWidth || r.width || 1);
        return points.every(
          ([x, y]) => document.elementFromPoint(r.left + x * scale, r.top + y * scale) === el,
        );
      }, c.points);
      if (onTop) return { frame, index: c.index, text: c.text, tap: c.tap };
    }
  }
  return null;
}

// Whether a highlight is drawn over the passage in its frame.
async function isMarked(passage: Passage): Promise<boolean> {
  const paragraphs = await passage.frame.evaluate(frameParagraphs, TAP_LINE).catch(() => []);
  return paragraphs[passage.index]?.marked ?? false;
}

// Open the book and jump to the read's first open chapter through the visible Contents list, so each reader lands on the same
// page of the same chapter (same device profile, default settings) and can find A's passage there.
async function openReader(browser: Browser, storageState: string, chapter: string): Promise<Page> {
  // Tall enough that a mark's window leaves another whole paragraph of the page uncovered.
  const ctx = await browser.newContext({ storageState, viewport: { width: 1280, height: 1200 } });
  const page = await ctx.newPage();
  await page.goto(`/read/${SLUG}`);
  // "Opening book…" is the reader's status until the engine is ready.
  await expect(page.getByRole("status").filter({ hasText: "Opening book" })).toHaveCount(0, {
    timeout: 30_000,
  });
  await waitForShownPage(page);
  const from = await readerPosition(page);
  await page.getByRole("button", { name: "Contents" }).click();
  const toc = page.getByRole("navigation", { name: /table of contents/i });
  await expect(toc).toBeVisible();
  await toc.getByRole("button", { name: chapter, exact: true }).first().click();
  await expect(toc).toHaveCount(0);
  // The jump has landed when the position moved, or the reader already stood at the start
  // of a resource (a reader whose saved place is that chapter's first page).
  await expect
    .poll(async () => {
      const now = await readerPosition(page);
      return now !== from || (now ?? "").endsWith("@0");
    })
    .toBe(true);
  await waitForShownPage(page);
  return page;
}

// Tap a passage the way a reader does: a single click on its first line. Decorations
// are drawn with the CSS Custom Highlight API (no DOM element to click), and the reader
// resolves a tap inside a highlighted range to that annotation.
async function tapParagraph(passage: Passage): Promise<void> {
  await passage.frame.locator("p").nth(passage.index).click({ position: passage.tap });
}

// Tap a marked passage once its highlight is drawn, and wait for its popover.
async function tapOpen(passage: Passage, popover: Locator): Promise<void> {
  await expect
    .poll(() => isMarked(passage), { message: "the passage's highlight was never drawn" })
    .toBe(true);
  await tapParagraph(passage);
  await expect(popover).toBeVisible();
}

test.describe("social reading: three-reader gate", () => {
  // What the run has written, each with the account that wrote it. The accounts persist across runs, and B's answer outlives A's
  // highlight, so each takes its own back, whether the test passed or not.
  const made: { as: "plus" | "social-b"; id: string }[] = [];

  test.afterEach(async ({ browser, baseURL }) => {
    for (const { as, id } of made.splice(0)) {
      const context = await browser.newContext({ storageState: `e2e/.auth/${as}.json` });
      const gone = await context.request.delete(`/api/v1/annotations/${id}`, {
        headers: { origin: baseURL ?? "" },
      });
      // 404: the write it names never reached the server.
      expect(gone.ok() || gone.status() === 404, `${as}'s note was not removed`).toBe(true);
      await context.close();
    }
  });

  test("A shares with the read, B sees and answers, C never sees it", async ({ browser }) => {
    // Three signed-in readers against the live site, each opening a book and paging to a
    // chapter.
    test.setTimeout(240_000);

    const { title, chapter } = await ensureRead(browser);
    const a = await openReader(browser, "e2e/.auth/plus.json", chapter);
    // A passage A has not marked yet: one A already highlighted opens A's edit popover on
    // a click instead of a fresh selection.
    const passage = await findParagraph(a, undefined, true);
    // A triple-click is a real user gesture (not a synthetic Selection): it fires the
    // reader's textSelected, which opens the SelectionToolbar.
    await passage.frame.locator("p").nth(passage.index).click({ clickCount: 3 });
    const toolbar = a.getByRole("group", { name: /highlight selection/i });
    await expect(toolbar).toBeVisible();
    // "Share with my read" only shows to a reader with a seat in a read of this book: A leads one.
    await toolbar.getByRole("button", { name: /share with my read/i }).click();
    // Any color saves the highlight; with the toggle on it is shared with the read.
    const saving = a.waitForRequest(
      (r) => r.method() === "POST" && r.url().endsWith("/api/v1/annotations"),
    );
    await toolbar
      .getByRole("button", { name: /highlight:/i })
      .first()
      .click();
    const { id: highlight } = (await saving).postDataJSON() as { id: string };
    made.push({ as: "plus", id: highlight });
    // The write surfaces through the visible saving indicator, never swallowed: wait for
    // it to settle, then confirm no error took its place.
    await expect(toolbar).toHaveCount(0);
    await expect(a.getByText(/^Saving/)).toHaveCount(0);
    await expect(a.getByText(/could not/i)).toHaveCount(0);

    const b = await openReader(browser, "e2e/.auth/social-b.json", chapter);
    // The chip's name carries the count of the read's notes after the label. The layer is on from the start for a new reader.
    const readLayer = b.getByRole("button", { name: /^my read/i });
    if ((await readLayer.getAttribute("aria-pressed")) !== "true") await readLayer.click();
    const bPassage = await findParagraph(b, passage.text);
    // Tapping A's shared passage opens the attribution popover.
    const attribution = b.getByRole("dialog", { name: /annotation by/i });
    await tapOpen(bPassage, attribution);

    // Reply via the visible composer in the popover.
    const replyText = `I noticed that too. Read ${new Date().toUTCString()}.`;
    await attribution.getByPlaceholder(/reply to this passage/i).fill(replyText);
    // The popover shows the reply before the server answers, so what is checked is the server's answer.
    const saved = b.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/api/v1/annotations"),
    );
    await attribution.getByRole("button", { name: /^reply$/i }).click();
    const { id: answer } = (await saved).request().postDataJSON() as { id: string };
    made.push({ as: "social-b", id: answer });
    expect((await saved).status()).toBe(201);
    await expect(attribution.getByText(replyText)).toBeVisible();

    const c = await openReader(browser, "e2e/.auth/social-c.json", chapter);
    // The reader draws the notes its page came with: B's holds A's highlight and the answer, C's neither.
    for (const [reader, holds] of [
      [b, true],
      [c, false],
    ] as const) {
      const sent = await (await reader.request.get(`/read/${SLUG}`)).text();
      expect(sent.includes(highlight)).toBe(holds);
      expect(sent.includes(replyText)).toBe(holds);
    }
    // A reader with no seat has no read layer at all.
    await expect(c.getByRole("button", { name: /^my read/i })).toHaveCount(0);
    // With every layer C is offered turned on, C still sees nothing of the read.
    const off = c
      .getByRole("group", { name: "Reading layers" })
      .getByRole("button", { pressed: false });
    while ((await off.count()) > 0) await off.first().click();
    // Tapping the very passage A shared opens no attribution popover for C.
    const cPassage = await findParagraph(c, passage.text);
    expect(await isMarked(cPassage)).toBe(false);
    await tapParagraph(cPassage);
    await expect(c.getByRole("dialog", { name: /annotation by/i })).toHaveCount(0);
    // And C cannot see B's reply text anywhere on the page.
    await expect(c.getByText(replyText)).toHaveCount(0);

    // The read keeps its own copy of the book: B's answer under A's shared passage is in it.
    const copy = await a.context().newPage();
    await copy.goto("/reads");
    await copy.getByRole("link", { name: title }).first().click();
    await copy.getByRole("link", { name: /^our copy/i }).click();
    await expect(copy.getByRole("heading", { level: 1, name: /^our copy of/i })).toBeVisible();
    await expect(copy.getByText(replyText)).toBeVisible();
    await copy.close();

    // A's highlight is still there after a reload.
    await a.reload();
    // One mark opened straight after another shows its own note, never the last one's.
    const own = await findParagraph(a, passage.text);
    const edit = a.getByRole("dialog", { name: /edit annotation/i });
    await tapOpen(own, edit);
    // Found while the first mark's window is open, so that window does not lie over it.
    const second = (await paragraphOnTop(a, undefined, true))!;
    await second.frame.locator("p").nth(second.index).click({ clickCount: 3 });
    await toolbar.getByRole("button", { name: "Note", exact: true }).click();
    const note = "A note on the second passage.";
    await a.getByRole("textbox", { name: "Add a note" }).last().fill(note);
    const save = a.getByRole("button", { name: "Save", exact: true });
    const noting = a.waitForRequest(
      (r) => r.method() === "POST" && r.url().endsWith("/api/v1/annotations"),
    );
    await save.click();
    made.push({ as: "plus", id: ((await noting).postDataJSON() as { id: string }).id });
    // The mark is drawn before the server answers. The note box closes after, and until then a tap on a mark does nothing.
    await expect(save).toHaveCount(0);
    await expect.poll(() => isMarked(second)).toBe(true);
    await tapOpen(own, edit);
    const box = edit.getByRole("textbox", { name: "Add a note" });
    await expect(box).toHaveValue("");
    await tapParagraph(second);
    await expect(box).toHaveValue(note);

    await a.context().close();
    await b.context().close();
    await c.context().close();
  });
});
