import { readFile } from "node:fs/promises";
import type { Frame, Page } from "@playwright/test";
import { smallEpub } from "../helpers";
import { expect, test } from "./fixtures";

const WORDS = "The quick brown fox jumps over the lazy dog near the river bank. ";
const PAGES = `<p>${WORDS.repeat(400)}</p>`;
const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#a53"/></svg>`;

const book = (title: string) =>
  smallEpub(title, {
    chapters: [
      ["The First Part", `<p><img src="art/fox.svg" alt="A fox"/></p>${PAGES}`],
      ["The Second Part", PAGES],
    ],
    files: {
      "style.css": `h1 { letter-spacing: 7px; background-image: url("art/fox.svg"); }`,
      "art/fox.svg": PICTURE,
    },
  });

async function add(page: Page, name: string, buffer: Buffer) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add a book" }).click();
  await (await chooser).setFiles({ name, mimeType: "application/octet-stream", buffer });
}

/** The page of the book that is showing: Readium keeps the ones before and after it in hidden frames. */
async function showing(page: Page): Promise<Frame> {
  let found: Frame | null = null;
  await expect
    .poll(async () => {
      for (const frame of page.frames()) {
        if (!frame.url().startsWith("blob:")) continue;
        const element = await frame.frameElement().catch(() => null);
        if (element && (await element.isVisible())) found = frame;
      }
      return !!found;
    })
    .toBe(true);
  return found!;
}

test("a reader's own EPUB opens, and its notes and place stay on the computer", async ({
  page,
  extensionUrl,
}) => {
  const outside: string[] = [];
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) outside.push(r.url());
  });
  await page.goto(`${extensionUrl}/reader.html`);
  await add(page, "fox.epub", await book("The Fox's Own Book"));
  await page.getByRole("link", { name: "The Fox's Own Book" }).click();

  // The book's own stylesheet and picture reach the page, the picture a stylesheet names too.
  let frame = await showing(page);
  const heading = frame.getByRole("heading", { name: "The First Part" });
  await expect(heading).toHaveCSS("letter-spacing", "7px");
  await expect(heading).toHaveCSS("background-image", /^url\("blob:/);
  await expect
    .poll(() => frame.getByAltText("A fox").evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(40);
  // Foxing has not read this book, so nothing offers to ask about it.
  await expect(page.getByRole("button", { name: "Ask about this book" })).toHaveCount(0);

  // A note on a passage.
  const word = await frame.getByText("quick brown").first().boundingBox();
  const corner = await (await frame.frameElement()).boundingBox();
  await page.mouse.dblclick(corner!.x + word!.x + 30, corner!.y + word!.y + 8);
  await page
    .getByRole("group", { name: "Highlight selection" })
    .getByRole("button", { name: "Note" })
    .click();
  await page.getByRole("textbox", { name: "Add a note" }).fill("Mine alone.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog", { name: "Add a note" })).toHaveCount(0);

  // Some pages on, the place is kept.
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Next page" }).click();
  await page.getByRole("link", { name: "Close, back to your library" }).click();
  await expect(page.getByText(/^[1-9]\d?% read$/)).toBeVisible();

  // Closed and opened again, the browser still has both.
  await page.reload();
  await page.getByRole("link", { name: "The Fox's Own Book" }).click();
  frame = await showing(page);
  await expect(frame.getByRole("heading", { name: "The First Part" })).not.toBeInViewport();
  await page.getByRole("button", { name: "Contents" }).click();
  await expect(page.getByText("Mine alone.")).toBeVisible();

  expect(outside, "the book was read without a request to any server").toEqual([]);
});

test("a Kindle file opens", async ({ page, extensionUrl }) => {
  await page.goto(`${extensionUrl}/reader.html`);
  const file = new URL("../../../../packages/core/test/fixtures/small.azw3", import.meta.url);
  await add(page, "small.azw3", await readFile(file));
  await page.getByRole("link", { name: "Kindle Café & Co" }).click();
  await expect((await showing(page)).getByRole("heading").first()).toBeVisible();
});

test("a copy-protected file is refused, and a book can be removed", async ({
  page,
  extensionUrl,
}) => {
  await page.goto(`${extensionUrl}/reader.html`);
  await add(
    page,
    "locked.epub",
    await smallEpub("Locked", { files: { "META-INF/rights.xml": "<rights/>" } }),
  );
  await expect(page.getByRole("alert").filter({ hasText: "locked.epub" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Locked" })).toHaveCount(0);

  await add(page, "open.epub", await smallEpub("Open"));
  await expect(page.getByRole("link", { name: "Open" })).toBeVisible();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("link", { name: "Open" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("No books here yet.")).toBeVisible();
});
