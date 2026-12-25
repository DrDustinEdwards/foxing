import { type Page, expect, test } from "@playwright/test";
import { MONEY_OPEN } from "../../../../packages/client/src/not-open";

// The leader's screens through the visible controls: a draft is started, looked over and deleted, so the shared account keeps nothing.
const DRAFT = "Browser test draft";

/** Starts a draft through the form, runs the test's own steps, then deletes that one draft if the steps did not; the account may lead only so many. */
async function withDraft(
  page: Page,
  baseURL: string | undefined,
  title: string,
  steps: () => Promise<void>,
) {
  try {
    await page.goto("/reads/new", { waitUntil: "networkidle" });
    await page.getByLabel("Title").fill(title);
    await page.getByRole("button", { name: /^start the draft$/i }).click();
    await steps();
  } finally {
    const headers = { origin: baseURL ?? "" };
    // Soft, so a clean-up that fails is reported without hiding what the steps themselves found.
    const mine = await page.request.get("/api/v1/reads/mine", { headers });
    expect.soft(mine.ok(), `listing the drafts to delete answered ${mine.status()}`).toBe(true);
    const { reads } = mine.ok()
      ? ((await mine.json()) as { reads: { id: string; title: string }[] })
      : { reads: [] };
    for (const r of reads.filter((r) => r.title === title)) {
      const gone = await page.request.delete(`/api/v1/reads/${r.id}`, { headers });
      expect.soft(gone.ok(), `deleting the draft answered ${gone.status()}`).toBe(true);
    }
  }
}

test.describe("leading a read (signed in)", () => {
  test("a draft is started, shows what publishing still needs, and is deleted", async ({
    page,
    baseURL,
  }) => {
    const title = `${DRAFT} ${Date.now().toString(36)}`;
    await withDraft(page, baseURL, title, async () => {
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
      await expect(page).toHaveURL(/\/reads$/);
      await expect(page.getByText(title)).toHaveCount(0);
    });
  });

  test("a read whose title has a word Foxing does not allow is refused, with the reason", async ({
    page,
    baseURL,
  }) => {
    await withDraft(page, baseURL, `${DRAFT} kys ${Date.now().toString(36)}`, async () => {
      await expect(page.getByRole("alert")).toContainText(/words foxing does not allow/i);
      await expect(page).toHaveURL(/\/reads\/new$/);
    });
  });

  test("the payouts page says what a leader keeps", async ({ page }) => {
    // Until paid reads open (NOT_OPEN), the page answers 404, which e2e/shell.spec.ts checks.
    test.skip(!MONEY_OPEN, "Payouts are not open yet");
    await page.goto("/payouts", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1, name: /^payouts$/i })).toBeVisible();
    await expect(page.getByText(/you keep 90%/i)).toBeVisible();
  });
});
