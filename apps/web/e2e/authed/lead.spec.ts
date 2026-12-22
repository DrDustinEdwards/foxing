import { type Page, expect, test } from "@playwright/test";

// The leader's screens through the visible controls: a draft is started, looked over and deleted, so the shared account keeps nothing.
const DRAFT = "Browser test draft";

/** Deletes the one draft a test made, if the test stopped before deleting it itself; the account may lead only so many. */
async function removeDraft(page: Page, baseURL: string | undefined, title: string) {
  const headers = { origin: baseURL ?? "" };
  const mine = await page.request.get("/api/v1/reads/mine", { headers });
  if (!mine.ok()) return;
  const { reads } = (await mine.json()) as { reads: { id: string; title: string }[] };
  for (const r of reads.filter((r) => r.title === title)) {
    await page.request.delete(`/api/v1/reads/${r.id}`, { headers });
  }
}

test.describe("leading a read (signed in)", () => {
  test("a draft is started, shows what publishing still needs, and is deleted", async ({
    page,
    baseURL,
  }) => {
    const title = `${DRAFT} ${Date.now().toString(36)}`;
    try {
      await page.goto("/reads/new", { waitUntil: "networkidle" });
      await page.getByLabel("Title").fill(title);
      await page.getByRole("button", { name: /^start the draft$/i }).click();

      await expect(page).toHaveURL(/\/reads\/[^/]+\/lead$/);
      await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
      await expect(page.getByText(/draft: only you see it/i)).toBeVisible();
      await expect(page.getByText(/choose its book, under details/i)).toBeVisible();
      await expect(page.getByRole("button", { name: /^publish$/i })).toBeDisabled();
      for (const tab of ["Schedule", "People", "Details"]) {
        await expect(page.getByRole("tab", { name: new RegExp(`^${tab}`) })).toBeVisible();
      }

      await page.getByRole("tab", { name: /^details/i }).click();
      await page.getByRole("button", { name: /^delete the draft$/i }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: /^delete the draft$/i })
        .click();
      await expect(page).toHaveURL(/\/clubs$/);
      await expect(page.getByText(title)).toHaveCount(0);
    } finally {
      await removeDraft(page, baseURL, title);
    }
  });

  test("a read whose title has a word Foxing does not allow is refused, with the reason", async ({
    page,
    baseURL,
  }) => {
    const title = `${DRAFT} kys ${Date.now().toString(36)}`;
    try {
      await page.goto("/reads/new", { waitUntil: "networkidle" });
      await page.getByLabel("Title").fill(title);
      await page.getByRole("button", { name: /^start the draft$/i }).click();
      await expect(page.getByRole("alert")).toContainText(/words foxing does not allow/i);
      await expect(page).toHaveURL(/\/reads\/new$/);
    } finally {
      await removeDraft(page, baseURL, title);
    }
  });

  test("the payouts page says what a leader keeps", async ({ page }) => {
    await page.goto("/payouts", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1, name: /^payouts$/i })).toBeVisible();
    await expect(page.getByText(/you keep 85%/i)).toBeVisible();
  });
});
