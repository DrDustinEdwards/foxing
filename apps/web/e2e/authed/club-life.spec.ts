import { expect, test } from "@playwright/test";

// A book club's life through the visible pages only: started, its invitation link shown, a discussion and a poll
// opened and voted in, a meeting scheduled and called off, dues refused to a leader who cannot take money, then closed, so the shared account keeps nothing.
// Picking a book and rating join this walk when the test data has a book to pick.
test("a book club is started, talked, voted and met in, and closed", async ({ page, baseURL }) => {
  const name = `Browser test club ${Date.now().toString(36)}`;
  try {
    await page.goto("/clubs", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1, name: "Book clubs" })).toBeVisible();
    await page.getByRole("link", { name: "Start a club", exact: true }).click();
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("About").fill("Made by a browser test.");
    await page.getByLabel("Who can find it").selectOption("private");
    await page.getByRole("button", { name: "Start the club", exact: true }).click();

    // The new club's own page, with its leader as the one member and no book yet.
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(page).toHaveURL(/\/clubs\/[a-z0-9-]+$/);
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

    // Dues are refused to a leader who cannot take money yet (no age confirmed, or no payouts).
    await page.getByLabel("Dues").selectOption({ label: "Each year" });
    await page.getByLabel("Amount in US dollars").fill("10");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: /could not save/i })).toBeVisible();

    await page.getByRole("button", { name: "Close this club", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Close the club" }).click();
    await expect(page).toHaveURL(/\/clubs$/);
    await expect(page.getByRole("link", { name })).toHaveCount(0);
  } finally {
    // Whatever failed above, the club this run made does not stay on the shared account.
    const headers = { origin: baseURL ?? "" };
    const mine = await page.request.get("/api/v1/clubs/mine", { headers });
    const { clubs } = mine.ok()
      ? ((await mine.json()) as { clubs: { id: string; name: string }[] })
      : { clubs: [] };
    for (const club of clubs.filter((c) => c.name === name)) {
      await page.request.delete(`/api/v1/clubs/${club.id}`, { headers });
    }
  }
});
