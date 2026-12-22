import { expect, test } from "@playwright/test";

// The reading companion against the real model, as the Plus account: a question typed in the reader's Ask panel gets
// a streamed answer, and no error is shown; then one sentence is put in plain English. About two cents a run.
const SLUG = "sailing-alone-around-the-world-slocum";

test("a Plus reader asks about the book and gets an answer", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto(`/read/${SLUG}`);
  await page.getByRole("button", { name: "Ask about this book" }).click();

  const box = page.getByRole("textbox", { name: "Ask about this book" });
  await box.fill("In one sentence, who is the narrator of this book?");
  const reply = page.waitForResponse(
    (r) => r.url().endsWith("/api/v1/companion") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  const first = await reply;
  const { bookId } = first.request().postDataJSON() as { bookId: string };
  // The first request of an account's life stops at the permission step; agreeing sends it again.
  if (first.status() === 403) {
    const again = page.waitForResponse(
      (r) => r.url().endsWith("/api/v1/companion") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Agree and continue" }).click();
    expect((await again).status()).toBe(200);
  }

  const answer = page.locator("[aria-live=polite] p").first();
  await expect(answer).toContainText(/Slocum/i, { timeout: 60_000 });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Report this answer" })).toBeVisible();

  // "In plain English" sits under Explain; selecting text inside the book's frame is not steady in a test, so the same
  // request the button makes is sent from the page.
  const PASSAGE = "I had resolved on a voyage around the world.";
  const plain = await page.evaluate(
    async ({ id, PASSAGE }) => {
      const res = await fetch("/api/v1/companion", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "plain_english",
          bookId: id,
          selection: { text: PASSAGE },
        }),
      });
      return { status: res.status, body: await res.text() };
    },
    { id: bookId, PASSAGE },
  );
  expect(plain.status).toBe(200);
  // A rewording, not an echo: the passage's one hard phrase, "resolved on", is said in plainer words the passage does not hold.
  // The answer streams in pieces that can split a phrase, so the pieces are joined before they are read.
  const said = plain.body
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => line.slice("data: ".length))
    .join("");
  expect(said).toMatch(/decid|made up|plan|determin|chose|chosen|going to|intend|commit|set on/i);
  expect(said).not.toMatch(/resolved on/i);
});
