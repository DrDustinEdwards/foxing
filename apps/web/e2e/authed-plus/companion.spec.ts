import { expect, test } from "@playwright/test";

// The reading companion against the real model, as the Plus account: a question typed in the reader's Ask panel gets
// a streamed answer, and no error is shown. The words are the model's own, so only that there are some is checked.
const SLUG = process.env.E2E_BOOK_SLUG ?? "said-the-fisherman-pickthall";

test("a Plus reader asks about the book and gets an answer", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto(`/read/${SLUG}`);
  await page.getByRole("button", { name: "Ask about this book" }).click();

  const box = page.getByRole("textbox", { name: "Ask about this book" });
  await box.fill("In one sentence, who is the main character of this book?");
  const reply = page.waitForResponse(
    (r) => r.url().endsWith("/api/v1/companion") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  const first = await reply;
  // The first request of an account's life stops at the permission step; agreeing sends it again.
  if (first.status() === 403) {
    const again = page.waitForResponse(
      (r) => r.url().endsWith("/api/v1/companion") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Agree and continue" }).click();
    expect((await again).status()).toBe(200);
  }

  const answer = page.locator("[aria-live=polite] p").first();
  await expect(answer).toHaveText(/\w{2,} \w+/, { timeout: 60_000 });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Report this answer" })).toBeVisible();
});
