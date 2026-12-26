// The extension on a store's page. No store is asked for anything: each page here is written by the test and served in the
// store's place, and Foxing is the fixture's stand-in.
import type { BrowserContext, Page } from "@playwright/test";
import type { ExtensionBook } from "@foxing/types";
import { expect, type FakeFoxing, FOXING, test } from "./fixtures";

const LISTED: ExtensionBook[] = [
  {
    slug: "pride-and-prejudice-austen",
    title: "Pride and Prejudice",
    author: "Jane Austen",
    free: true,
    marks: ["A Book Club pick"],
  },
];

const AMAZON = (title: string, author: string) => `<!doctype html><title>${title}</title>
  <span id="productTitle"> ${title} </span>
  <div id="bylineInfo"><span class="author"><a href="/a">${author}</a> (Author)</span></div>
  <div id="detailBullets_feature_div"><ul><li>ISBN-13 : 978-0141439518</li></ul></div>`;

const GOODREADS = (title: string, author: string) => `<!doctype html><title>${title}</title>
  <script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Book",
    name: title,
    author: [{ "@type": "Person", name: author }],
    isbn: "9780141439518",
  })}</script><h1>${title}</h1>`;

/** Serves `html` where the store's page would be, and opens it. */
async function open(context: BrowserContext, url: string, html: string): Promise<Page> {
  await context.route(`${new URL(url).origin}/**`, (route) =>
    route.fulfill({ contentType: "text/html", body: html }),
  );
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

const list = (foxing: FakeFoxing) => {
  foxing.answers["GET /api/v1/extension/books"] = { books: LISTED };
};

test.describe("the tag on a store's page", () => {
  test("marks a book Foxing has free, on Amazon and on Goodreads, and nothing else", async ({
    context,
    foxing,
    extensionUrl,
  }) => {
    expect(extensionUrl).toContain("chrome-extension://");
    list(foxing);
    const amazon = await open(
      context,
      "https://www.amazon.com/dp/0141439513",
      AMAZON("Pride and Prejudice (Penguin Classics)", "Jane Austen"),
    );
    const tag = amazon.getByRole("link", { name: "Free to read on Foxing" });
    await expect(tag).toHaveAttribute("href", `${FOXING}/books/pride-and-prejudice-austen`);
    await expect(amazon.getByText("A Book Club pick")).toBeVisible();
    await amazon.getByRole("button", { name: "Hide the Foxing tag" }).click();
    await expect(tag).toHaveCount(0);

    const goodreads = await open(
      context,
      "https://www.goodreads.com/book/show/1885",
      GOODREADS("Pride and Prejudice", "Jane Austen"),
    );
    await expect(goodreads.getByRole("link", { name: "Free to read on Foxing" })).toBeVisible();

    const other = await open(
      context,
      "https://bookshop.org/p/books/a-new-novel",
      GOODREADS("A Novel Foxing Does Not List", "Someone New"),
    );
    await other.waitForLoadState("load");
    await expect(other.locator("foxing-tag")).toHaveCount(0);

    // The list is fetched once for all three pages, and no page's book is sent anywhere.
    expect(foxing.asked.map((a) => `${a.method} ${a.path}`)).toEqual([
      "GET /api/v1/extension/books",
    ]);
  });
});

/**
 * The toolbar button's window, opened as a tab: Playwright cannot reach the window Chrome hangs from the button. A tab of its own
 * is the tab in front, so the window is told the store's tab is.
 */
async function popup(context: BrowserContext, extensionUrl: string, store: string): Promise<Page> {
  const page = await context.newPage();
  await page.addInitScript((pattern) => {
    const query = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = ((asked: chrome.tabs.QueryInfo) =>
      query(asked.active ? { url: pattern } : asked)) as typeof chrome.tabs.query;
  }, `${store}/*`);
  await page.goto(`${extensionUrl}/popup.html`);
  return page;
}

const API = "/api/v1";
const CLUB = {
  id: "club1",
  slug: "the-tuesday-readers",
  name: "The Tuesday Readers",
  memberCan: ["post"],
  seat: { role: "owner", status: "active" },
};
const wanted = (id: string, title: string) => ({
  book: { id, slug: id, title, author: "Jane Austen" },
  pitch: null,
  addedBy: null,
  canRemove: true,
});

test.describe("the toolbar button", () => {
  test("names the page's book and asks a reader who is signed out to sign in", async ({
    context,
    foxing,
    extensionUrl,
  }) => {
    list(foxing);
    await open(
      context,
      "https://www.goodreads.com/book/show/1885",
      GOODREADS("Pride and Prejudice", "Jane Austen"),
    );
    const page = await popup(context, extensionUrl, "https://www.goodreads.com");
    await expect(page.getByRole("heading", { name: "Pride and Prejudice" })).toBeVisible();
    await expect(page.getByText("A Book Club pick")).toBeVisible();
    await expect(page.getByRole("link", { name: "Read it free on Foxing" })).toHaveAttribute(
      "href",
      `${FOXING}/books/pride-and-prejudice-austen`,
    );
    await expect(page.getByRole("link", { name: "Sign in to Foxing" })).toHaveAttribute(
      "href",
      `${FOXING}/login`,
    );
    await expect(page.getByRole("button", { name: "Want to read" })).toHaveCount(0);
  });

  test("shelves the book, sends it to a club, and starts the club's vote", async ({
    context,
    foxing,
    extensionUrl,
  }) => {
    list(foxing);
    Object.assign(foxing.answers, {
      [`GET ${API}/me`]: { user: { id: "u1", email: "reader@example.com" }, profile: null },
      [`GET ${API}/clubs/mine`]: { clubs: [CLUB] },
      [`GET ${API}/clubs/closed`]: { clubs: [] },
      [`POST ${API}/library/import`]: {
        matched: 0,
        kept: 1,
        already: 0,
        skipped: 0,
        full: 0,
        club: 1,
      },
      [`GET ${API}/clubs/club1/shelf`]: {
        want: [wanted("b1", "Emma"), wanted("b2", "A New Novel")],
        suggestions: [],
        record: { books: [], best: [], comments: 0, meetings: 0 },
        goal: null,
      },
      [`POST ${API}/reads/club1/polls`]: { poll: { id: "p1" } },
    });
    await open(
      context,
      "https://www.amazon.com/dp/0000000000",
      AMAZON("A New Novel", "Someone New"),
    );
    const page = await popup(context, extensionUrl, "https://www.amazon.com");
    await expect(page.getByRole("heading", { name: "A New Novel" })).toBeVisible();
    const sent = (path: string) =>
      foxing.asked
        .filter((a) => a.method === "POST" && a.path === `${API}${path}`)
        .map((a) => a.body);

    await page.getByRole("button", { name: "Want to read" }).click();
    await expect(page.getByText("Saved to Want to read.")).toBeVisible();
    const row = { title: "A New Novel", author: "Someone New", isbn13: "9780141439518" };
    expect(sent("/library/import")).toEqual([{ rows: [{ ...row, status: "want" }] }]);

    await page.getByRole("button", { name: "Add to The Tuesday Readers’s list" }).click();
    await expect(
      page.getByText("On the list of books The Tuesday Readers wants to read."),
    ).toBeVisible();
    expect(sent("/library/import")[1]).toEqual({
      rows: [{ ...row, status: "want" }],
      clubId: "club1",
    });

    await page.getByRole("button", { name: "Start a vote between the 2 books" }).click();
    await expect(page.getByText("The vote is open.")).toBeVisible();
    expect(sent("/reads/club1/polls")).toEqual([
      {
        title: "Which book next?",
        pollType: "irv",
        options: [
          { id: "b1", label: "Emma by Jane Austen", bookId: "b1" },
          { id: "b2", label: "A New Novel by Jane Austen", bookId: "b2" },
        ],
      },
    ]);
    await expect(page.getByRole("button", { name: "Copy the club’s link" })).toBeVisible();
  });
});
