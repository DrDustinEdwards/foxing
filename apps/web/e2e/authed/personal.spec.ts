import { type Page, expect, test } from "@playwright/test";
import { failApiWrite, removeAndWait } from "../helpers";

async function goalIds(page: Page): Promise<string[]> {
  const res = await page.request.get("/api/v1/goals");
  expect(res.ok(), "the goals were not listed").toBe(true);
  const { goals } = (await res.json()) as { goals: { goal: { id: string } }[] };
  return goals.map((g) => g.goal.id);
}

test.describe("reading goals (signed in)", () => {
  let kept: string[] = [];
  test.beforeEach(async ({ page }) => {
    kept = await goalIds(page);
  });

  // Whatever failed, the goal this run made does not stay on the shared account.
  test.afterEach(async ({ page, baseURL }) => {
    for (const id of (await goalIds(page)).filter((id) => !kept.includes(id))) {
      const headers = { origin: baseURL ?? "" };
      const gone = await page.request.delete(`/api/v1/goals/${id}`, { headers });
      expect(gone.ok(), `goal ${id} was not removed`).toBe(true);
    }
  });

  test("the goals page renders and a new goal appears through the visible form", async ({
    page,
  }) => {
    await page.goto("/goals", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /reading goals/i })).toBeVisible();

    const target = `${90 + (Date.now() % 9)}`; // an unusual target so the assertion is specific
    // A run that failed before its clean-up can leave a goal with the same target behind.
    const rows = page.locator("li", { hasText: new RegExp(`${target} books`, "i") });
    const before = await rows.count();
    await page.getByRole("button", { name: /set goal/i }).scrollIntoViewIfNeeded();
    // The create form's number input is the first spinbutton on the page.
    await page.getByRole("spinbutton").first().fill(target);
    await page.getByRole("button", { name: /set goal/i }).click();

    await expect(rows).toHaveCount(before + 1);
    await expect(page.getByRole("alert")).toHaveCount(0);

    // Clean up: remove every goal with this target so the shared account stays tidy.
    for (let left = before + 1; left > 0; left--) {
      const remove = rows.first().getByRole("button", { name: /^remove$/i });
      await removeAndWait(page, remove, /^\/api\/v1\/goals\/[^/]+$/);
      await expect(rows).toHaveCount(left - 1);
    }
  });

  test("a failed goal write is surfaced, not silently swallowed", async ({ page }) => {
    await failApiWrite(page, /\/api\/v1\/goals/, "POST");
    await page.goto("/goals", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /set goal/i }).click();
    await expect(page.getByRole("alert")).toContainText(/could not save/i);
  });
});
