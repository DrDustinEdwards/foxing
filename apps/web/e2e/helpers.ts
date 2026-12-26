// Checks shared by the browser specs: the accessibility scan and the forced API failure.
import JSZip from "jszip";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Frame, type Locator, type Page } from "@playwright/test";

export async function expectNoSeriousViolations(page: Page, exclude?: string) {
  const axe = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]);
  if (exclude) axe.exclude(exclude);
  const results = await axe.analyze();
  const serious = results.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(serious, JSON.stringify(serious.map((v) => v.id))).toEqual([]);
}

/** No link or control of the header lies over another on `path`, at the widths laptops have. */
export async function expectHeaderClear(page: Page, path: string) {
  for (const width of [1200, 1280, 1366, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(path);
    expect(await headerOverlaps(page), `at ${width}px`).toEqual([]);
  }
}

/** The header's visible links and buttons that lie over one another, by name. */
function headerOverlaps(page: Page) {
  return page.getByRole("banner").evaluate((header) => {
    const boxes = [...header.querySelectorAll("a, button")]
      .filter((e) => e.checkVisibility() && !e.matches(".cap-skip-link, [href^='#']"))
      .map((e) => ({
        name: (e.getAttribute("aria-label") ?? e.textContent ?? "").trim(),
        box: e.getBoundingClientRect(),
      }))
      .filter(({ box }) => box.width > 1);
    return boxes.flatMap((a, i) =>
      boxes
        .slice(i + 1)
        .filter(
          ({ box }) =>
            a.box.left < box.right &&
            box.left < a.box.right &&
            a.box.top < box.bottom &&
            box.top < a.box.bottom,
        )
        .map((b) => `${a.name} over ${b.name}`),
    );
  });
}

/** Makes every `method` request matching `url` answer 500, so a spec can prove the failure is shown. */
export async function failApiWrite(page: Page, url: RegExp, method: string) {
  await page.route(url, (route) =>
    route.request().method() === method
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ status: 500, code: "server_error", detail: "boom" }),
        })
      : route.continue(),
  );
}

/**
 * Presses a Remove control, answers its question, and waits for the server to say it is gone. The page drops the row before the
 * request is answered, so a test that ends on the empty page can close it first and leave the row in the live database.
 */
export async function removeAndWait(page: Page, remove: Locator, path: RegExp) {
  await remove.click();
  const gone = page.waitForResponse(
    (r) => r.request().method() === "DELETE" && path.test(new URL(r.url()).pathname),
  );
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  expect((await gone).ok(), "the server did not remove it").toBe(true);
}

/** The signed-in account's handle, read from its own page. */
export async function handleFromMe(page: Page): Promise<string> {
  await page.goto("/me");
  const handle = await page
    .getByText(/^@[a-z0-9_.-]+$/i)
    .first()
    .innerText();
  return handle.replace(/^@/, "").trim();
}

/** Where the reader stands (reader-view sets it on each position change), so a page turn is waited on by its landing. */
export const readerPosition = (page: Page) =>
  page.getByTestId("reader-container").getAttribute("data-position");

/**
 * A small book, as a reader's own file: one page, or the chapters given (each a title and its markup). `files` are more files of the
 * book, by path: a stylesheet is linked from every chapter, and one under META-INF/ is left out of the book's own list.
 */
export function smallEpub(
  title: string,
  {
    chapters = [["One", "<p>A page of my own.</p>"]],
    files = {},
  }: { chapters?: [title: string, body: string][]; files?: Record<string, string | Buffer> } = {},
) {
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
  zip.file(
    "META-INF/container.xml",
    `<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  );
  const ids = chapters.map((_, i) => `c${i + 1}`);
  zip.file(
    "c.opf",
    `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">e2e</dc:identifier><dc:title>${title}</dc:title><dc:language>en</dc:language></metadata><manifest>${ids.map((id) => `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`).join("")}${Object.keys(
      files,
    )
      .filter((path) => !path.startsWith("META-INF/"))
      .map(
        (path, i) =>
          `<item id="f${i}" href="${path}" media-type="${path.endsWith(".css") ? "text/css" : "image/svg+xml"}"/>`,
      )
      .join(
        "",
      )}</manifest><spine>${ids.map((id) => `<itemref idref="${id}"/>`).join("")}</spine></package>`,
  );
  for (const [i, [name, body]] of chapters.entries())
    zip.file(
      `${ids[i]}.xhtml`,
      `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${name}</title>${Object.keys(files)
        .filter((path) => path.endsWith(".css"))
        .map((path) => `<link rel="stylesheet" href="${path}"/>`)
        .join("")}</head><body><h1>${name}</h1>${body}</body></html>`,
    );
  for (const [path, body] of Object.entries(files)) zip.file(path, body);
  return zip.generateAsync({ type: "nodebuffer" });
}

/** The pages of the open book that are showing. Readium keeps the ones before and after in hidden frames: only a visible one can be clicked. */
export async function showingFrames(page: Page): Promise<Frame[]> {
  const showing: Frame[] = [];
  for (const frame of page.frames()) {
    if (!frame.url().startsWith("blob:")) continue;
    const element = await frame.frameElement().catch(() => null);
    if (element && (await element.isVisible())) showing.push(frame);
  }
  return showing;
}
