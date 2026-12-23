import { type Page, expect, test } from "@playwright/test";
import { handleFromMe } from "../helpers";

// THE FEED VISIBILITY GATE, driven by two real signed-in users through visible controls
// only (e2e rule). User B is the Plus e2e account (this project's default session) and
// authors reviews. User A is the free e2e account (a second real browser context). A
// follows B, then:
//   - B's PUBLIC review reaches A (feed + profile).
//   - B's FRIENDS-only review is hidden from A until B adds A as a close friend.
//   - B's PRIVATE review never appears to A.
// B's profile shows a review's text; the feed shows only "reviewed <title>", so each review is of a book of its own.

/** Logs the picker's nth book with a review through the visible diary form; answers the book's title. */
async function logReview(page: Page, nth: number, reviewText: string, visibility: string) {
  // A fill before hydration never reaches the picker's state, so no results would come.
  await page.goto("/diary/new", { waitUntil: "networkidle" });
  await page.getByRole("combobox", { name: /find the book to log/i }).fill("the");
  await page.getByRole("listbox").getByRole("option").nth(nth).click();
  const logging = page.getByText(/^Logging/);
  await expect(logging).toBeVisible();
  const title = (await logging.innerText()).replace(/^Logging\s+/, "").trim();

  await page.getByLabel(/^Review$/i).fill(reviewText);
  await page.getByLabel(/who can see this/i).selectOption(visibility);
  await page.getByRole("button", { name: /^save entry$/i }).click();
  await expect(page).toHaveURL(/\/u\//);
  return title;
}

test.describe("social feed visibility (two real users)", () => {
  // The Plus account exists only for e2e: its diary is emptied after each run, whether the test passed or not.
  test.afterEach(async ({ page, baseURL }) => {
    const headers = { origin: baseURL ?? "" };
    const list = await page.request.get("/api/v1/diary", { headers });
    expect(list.ok(), "the diary was not listed to empty it").toBe(true);
    const { entries } = (await list.json()) as { entries: { id: string }[] };
    for (const e of entries) await page.request.delete(`/api/v1/diary/${e.id}`, { headers });
  });

  test("public visible, friends gated on close-friend, private never", async ({
    page,
    browser,
  }) => {
    // Two signed-in users, three diary entries and five profile visits.
    test.setTimeout(90_000);
    const stamp = Date.now().toString(36);
    // Plain sentences: the live screen reads the shared ones, and a bare code can look like spam to it.
    const publicReview = `I liked this more than I expected. Read ${stamp}.`;
    const friendsReview = `The middle dragged, but the ending made up for it. Read ${stamp}.`;
    const privateReview = `I only finished it because my sister asked. Read ${stamp}.`;

    // Identify both accounts.
    const bUsername = await handleFromMe(page); // Plus author

    const ctxA = await browser.newContext({ storageState: "e2e/.auth/user.json" });
    const pageA = await ctxA.newPage();
    const aUsername = await handleFromMe(pageA); // free follower
    expect(aUsername).not.toBe(bUsername);

    // Both accounts persist across runs, so start from the state this gate assumes: A's
    // profile is public (a private one hides B's close-friend control), A does not follow
    // B yet, and A is not B's close friend. Set each through the same visible controls if
    // an earlier run left it otherwise.
    await pageA.goto("/settings", { waitUntil: "networkidle" });
    const publicProfile = pageA.getByRole("switch", { name: /public profile/i });
    if ((await publicProfile.getAttribute("aria-checked")) !== "true") {
      await publicProfile.click();
      await pageA.getByRole("button", { name: /save visibility/i }).click();
      await expect(pageA.getByRole("status").filter({ hasText: /saved/i })).toBeVisible();
    }

    await page.goto(`/u/${aUsername}`);
    const closeFriend = page.getByRole("button", { name: /^(add close friend|close friend)$/i });
    if ((await closeFriend.innerText()).trim().toLowerCase() === "close friend") {
      await closeFriend.click();
    }
    await expect(page.getByRole("button", { name: /^add close friend$/i })).toBeVisible();

    await pageA.goto(`/u/${bUsername}`);
    const follow = pageA.getByRole("button", { name: /^(follow|following)$/i });
    if ((await follow.innerText()).trim().toLowerCase() === "following") {
      await follow.click();
      await expect(pageA.getByRole("button", { name: /^follow$/i })).toBeVisible();
    }

    // A follows B from B's profile.
    await pageA.getByRole("button", { name: /^follow$/i }).click();
    await expect(pageA.getByRole("button", { name: /^following$/i })).toBeVisible();

    // B authors three reviews at three visibilities.
    const publicBook = await logReview(page, 1, publicReview, "public");
    const friendsBook = await logReview(page, 2, friendsReview, "friends");
    const privateBook = await logReview(page, 3, privateReview, "private");
    const inFeed = (title: string) => pageA.getByRole("link", { name: title, exact: true });

    await pageA.goto(`/u/${bUsername}`);
    await expect(pageA.getByText(publicReview)).toBeVisible();
    await expect(pageA.getByText(friendsReview)).toHaveCount(0);
    await expect(pageA.getByText(privateReview)).toHaveCount(0);

    await pageA.goto("/feed");
    await expect(inFeed(publicBook)).toBeVisible();
    await expect(inFeed(friendsBook)).toHaveCount(0);
    await expect(inFeed(privateBook)).toHaveCount(0);

    await page.goto(`/u/${aUsername}`);
    await page.getByRole("button", { name: /^add close friend$/i }).click();
    // The label flips at once and the button stays disabled until the write has landed.
    await expect(page.getByRole("button", { name: /^close friend$/i })).toBeEnabled();

    await pageA.goto(`/u/${bUsername}`);
    await expect(pageA.getByText(publicReview)).toBeVisible();
    await expect(pageA.getByText(friendsReview)).toBeVisible();
    await expect(pageA.getByText(privateReview)).toHaveCount(0);

    await pageA.goto("/feed");
    await expect(inFeed(friendsBook)).toBeVisible();
    await expect(inFeed(privateBook)).toHaveCount(0);

    await ctxA.close();
  });
});
