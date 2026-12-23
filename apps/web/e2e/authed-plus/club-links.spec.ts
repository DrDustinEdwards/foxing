import { expect, test } from "@playwright/test";

// A club's leader saves the club's shop and site and takes the two files. The club is link only and is deleted at the end,
// so nothing of the test is ever listed. That the page shows the links only once the club is verified, and where to get the
// book a club is reading, is proven in test/club-links.integration.test.ts.
test.describe("a book club's own links and files (signed in, plus)", () => {
  let slug = "";

  test.afterEach(async ({ page, baseURL }) => {
    if (!slug) return;
    const headers = { origin: baseURL ?? "" };
    const found = await page.request.get(`/api/v1/clubs/${slug}`, { headers });
    const id = found.ok() ? ((await found.json()) as { club?: { id?: string } }).club?.id : null;
    if (id) await page.request.delete(`/api/v1/clubs/${id}`, { headers });
    slug = "";
  });

  test("the leader saves the links and downloads the members and the book list", async ({
    page,
  }) => {
    await page.goto("/clubs/new");
    await page.getByLabel("Name", { exact: true }).fill(`Links Club ${Date.now().toString(36)}`);
    await page.getByLabel("Who can find it").selectOption("private");
    await page.getByRole("button", { name: /^start the club$/i }).click();
    await expect(page).toHaveURL(/\/clubs\/(?!new$)[a-z0-9-]+$/);
    slug = page.url().split("/").at(-1) ?? "";

    await page.getByLabel("Shop link").fill("https://bookshop.org/shop/foxing-test");
    await page.getByLabel("Website").fill("https://example.org");
    await page.getByRole("button", { name: /^save the links$/i }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

    // An unverified club keeps them off its page.
    const club = (await (await page.request.get(`/api/v1/clubs/${slug}`)).json()) as {
      club: { shopUrl: string | null };
      leading: { shopUrl: string | null };
    };
    expect(club.club.shopUrl).toBeNull();
    expect(club.leading.shopUrl).toBe("https://bookshop.org/shop/foxing-test");

    for (const [name, head] of [
      [/members, with the day each joined/i, "name,username,role,joined"],
      [/the club's book list/i, "title,author,started,status"],
    ] as const) {
      const href = await page.getByRole("link", { name }).getAttribute("href");
      const file = await page.request.get(href ?? "");
      expect(file.ok()).toBe(true);
      expect(file.headers()["content-type"]).toContain("text/csv");
      expect((await file.text()).split(/\r?\n/)[0]).toBe(head);
    }
  });
});
