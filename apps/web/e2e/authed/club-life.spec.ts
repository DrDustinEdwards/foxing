import { type Page, expect, test } from "@playwright/test";
import { MONEY_OPEN } from "../../../../packages/client/src/not-open";

let name = "";

// Each test's club is started and closed through the visible controls.
test.beforeEach(async ({ page }) => {
  name = `Browser test club ${Date.now().toString(36)}`;
  await page.goto("/clubs", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1, name: "Book clubs" })).toBeVisible();
  await page.getByRole("link", { name: "Start a club", exact: true }).first().click();
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("About").fill("Made by a browser test.");
  await page.getByLabel("Who can find it").selectOption("private");
  await page.getByRole("button", { name: "Start the club", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page).toHaveURL(/\/clubs\/(?!new$)[a-z0-9-]+$/);
});

async function closeClub(page: Page) {
  await page.getByRole("button", { name: "Close this club", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Close the club" }).click();
  await expect(page).toHaveURL(/\/clubs$/);
  await expect(page.getByRole("link", { name })).toHaveCount(0);
}

// Whatever failed, the club this run made does not stay on the shared account.
test.afterEach(async ({ page, baseURL }) => {
  const call = async <T>(method: string, path: string): Promise<T> => {
    const headers = { origin: baseURL ?? "" };
    const res = await page.request.fetch(`/api/v1${path}`, { method, headers });
    expect(res.ok(), `${method} ${path} answered ${res.status()}`).toBe(true);
    return res.json();
  };
  const { clubs } = await call<{ clubs: { id: string; name: string }[] }>("GET", "/clubs/mine");
  for (const club of clubs.filter((c) => c.name === name)) {
    const page = await call<{ club: { reading: { id: string }[] } }>("GET", `/clubs/${club.id}`);
    for (const read of page.club.reading) await call("POST", `/reads/${read.id}/finish`);
    await call("DELETE", `/clubs/${club.id}`);
  }
});

// Through the visible pages only: the invitation link, a discussion and a poll opened and voted in, a meeting scheduled and called
// off, and dues refused to a leader who cannot take money.
test("a book club is started, talked, voted and met in, and closed", async ({ page }) => {
  // Its leader is the one member, and it has no book yet.
  await expect(page.getByText("The club is between books.")).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Pick our next book", exact: true }),
  ).toBeVisible();
  // The invitation is the join link.
  await expect(page.getByRole("main").getByText(/\/join\/[A-Za-z0-9]+/)).toBeVisible();

  await page.getByRole("button", { name: "New thread", exact: true }).click();
  await page.getByLabel("Thread title").fill("What shall we read first?");
  await page.getByRole("button", { name: "Post thread", exact: true }).click();
  await expect(page.getByRole("link", { name: /what shall we read first\?/i })).toBeVisible();

  await page.getByRole("button", { name: "New poll", exact: true }).click();
  await page.getByLabel("Poll question").fill("Our first book");
  await page.getByLabel("What are the choices?").selectOption("text");
  await page.getByLabel("Option 1").fill("Emma");
  await page.getByLabel("Option 2").fill("Persuasion");
  await page.getByRole("button", { name: "Create poll", exact: true }).click();
  const emma = page
    .getByRole("list", { name: "Our first book" })
    .getByRole("button", { name: /emma/i });
  await emma.click();
  await expect(emma).toHaveAttribute("aria-pressed", "true");
  await expect(emma).toContainText("1 vote");

  // A meeting: scheduled for next month, answered, then called off.
  const meetings = page.locator("#meetings");
  await meetings.getByRole("button", { name: "Add", exact: true }).click();
  await meetings.getByLabel("What is the meeting?").fill("First evening");
  const soon = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 16);
  await meetings.getByLabel("Starts").fill(soon);
  await meetings.getByLabel("Video link").fill("https://example.com/meet");
  await meetings.getByRole("button", { name: "Schedule", exact: true }).click();
  const going = meetings.getByRole("button", { name: "Going", exact: true });
  await going.click();
  await expect(going).toHaveAttribute("aria-pressed", "true");
  await expect(meetings.getByText("1 going")).toBeVisible();
  await meetings.getByRole("button", { name: "Call off", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Call off" }).click();
  await expect(meetings.getByRole("button", { name: "Call off", exact: true })).toHaveCount(0);

  if (MONEY_OPEN) {
    // Dues are refused to a leader who cannot take money yet (no age confirmed, or no payouts).
    await page.getByLabel("Dues").selectOption({ label: "Each year" });
    await page.getByLabel("Amount in US dollars").fill("10");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: /18 or older|payouts/i })).toBeVisible();
  } else {
    // Dues are not open yet (NOT_OPEN), so the club's form does not ask for them.
    await expect(page.getByLabel("Dues")).toHaveCount(0);
  }
  await closeClub(page);
});

// @live: a book Foxing holds the text of has chapters to read, and the pull request's seeded books have none.
test(
  "a club picks its next book, finishes it, and rates it",
  { tag: "@live" },
  async ({ page }) => {
    test.setTimeout(90_000);
    const slug = process.env.E2E_BOOK_SLUG ?? "said-the-fisherman-pickthall";
    const clubUrl = page.url();
    await page.goto(`/books/${slug}`, { waitUntil: "networkidle" });
    const title = await page.getByRole("heading", { level: 1 }).innerText();
    await page.getByRole("group", { name: "Shelf" }).getByText("Finished").click();

    await page.goto(clubUrl, { waitUntil: "networkidle" });
    await page.getByRole("combobox", { name: "Pick our next book", exact: true }).fill(title);
    await page.getByRole("option", { name: title }).first().click();
    await page.getByRole("button", { name: `Start reading ${title}` }).click();
    await page.getByRole("link", { name: title }).click();

    await page.getByLabel("Your rating").selectOption("4");
    await page.getByLabel("Share it with everyone here").check();
    await page.getByRole("button", { name: "Save rating" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: / · 4 of 5/ })).toBeVisible();

    await page.getByRole("link", { name: "Lead this read" }).click();
    await page.getByRole("tab", { name: /^details/i }).click();
    await page.getByRole("button", { name: "Finish the read" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Finish the read" }).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);

    await page.goto(clubUrl, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Read before" })).toBeVisible();
    await closeClub(page);
  },
);

// A link such as the Grok bot's names the first book. The club has the same name as the one above, so both are cleaned up.
test(
  "a club started from a book's link is already reading it",
  { tag: "@live" },
  async ({ page }) => {
    const slug = process.env.E2E_BOOK_SLUG ?? "said-the-fisherman-pickthall";
    await page.goto(`/books/${slug}`);
    const title = await page.getByRole("heading", { level: 1 }).innerText();
    await page.goto(`/clubs/new?book=${slug}`, { waitUntil: "networkidle" });
    await expect(page.getByText(`starting with ${title}`)).toBeVisible();
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Who can find it").selectOption("private");
    await page.getByRole("button", { name: "Start the club", exact: true }).click();
    await expect(page).toHaveURL(/\/clubs\/(?!new)[a-z0-9-]+$/);
    await expect(page.getByRole("heading", { name: "Reading now" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: title }).first()).toBeVisible();
  },
);
