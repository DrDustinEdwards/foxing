import { expect, test } from "@playwright/test";

// The leader's screens through the visible controls: a draft is started, looked over and deleted, so the shared account keeps nothing.
const DRAFT = "Browser test draft";

test.describe("leading a read (signed in)", () => {
  // A run that stopped before its own delete leaves a draft behind; the account may lead only so many.
  test.afterEach(async ({ page, baseURL }) => {
    const headers = { origin: baseURL ?? "" };
    const mine = await page.request.get("/api/v1/reads/mine", { headers });
    if (!mine.ok()) return;
    const { reads } = (await mine.json()) as {
      reads: { id: string; title: string; state: string }[];
    };
    for (const r of reads) {
      if (r.state === "draft" && r.title.startsWith(DRAFT)) {
        await page.request.delete(`/api/v1/reads/${r.id}`, { headers });
      }
    }
  });

  test("a draft is started, shows what publishing still needs, and is deleted", async ({
    page,
  }) => {
    const title = `${DRAFT} ${Date.now().toString(36)}`;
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
  });

  test("a read whose title has a word Foxing does not allow is refused, with the reason", async ({
    page,
  }) => {
    await page.goto("/reads/new", { waitUntil: "networkidle" });
    await page.getByLabel("Title").fill("kys");
    await page.getByRole("button", { name: /^start the draft$/i }).click();
    await expect(page.getByRole("alert")).toContainText(/words foxing does not allow/i);
    await expect(page).toHaveURL(/\/reads\/new$/);
  });

  test("the payouts page says what a leader keeps", async ({ page }) => {
    await page.goto("/payouts", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1, name: /^payouts$/i })).toBeVisible();
    await expect(page.getByText(/you keep 85%/i)).toBeVisible();
  });
});
