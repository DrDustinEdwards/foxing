import { expect, test } from "@playwright/test";

// The signed-in app shell with a real session: the account button replaces Sign in,
// and "/" hands off to /today.
test.describe("app shell (signed in)", () => {
  test('"/" redirects a signed-in visitor to /today', async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/today/);
  });

  test("the header shows the account button, not Sign in", async ({ page }) => {
    await page.goto("/today");
    const header = page.getByRole("banner");
    await expect(header.getByRole("button", { name: /your account/i })).toBeVisible();
    await expect(header.getByRole("link", { name: /^sign in$/i })).toHaveCount(0);
  });

  test("the menu names the four places; the account menu holds the people and the reading record", async ({
    page,
  }) => {
    await page.goto("/today", { waitUntil: "networkidle" });
    const header = page.getByRole("banner");
    for (const name of [/^today$/i, /^library$/i, /^clubs$/i]) {
      await expect(
        header.getByRole("navigation", { name: "Main" }).getByRole("link", { name }),
      ).toBeVisible();
    }
    await header.getByRole("button", { name: /your account/i }).click();
    for (const name of [
      /^overview$/i,
      /^diary$/i,
      /^stats$/i,
      /^lists$/i,
      /^friends$/i,
      /^reads$/i,
    ]) {
      await expect(header.getByRole("link", { name })).toBeVisible();
    }
    // What moved to the main menu is not listed twice.
    for (const name of [/^feed$/i, /^people$/i, /^find next book$/i]) {
      await expect(header.getByRole("link", { name })).toHaveCount(0);
    }
  });

  // The rule that private pages carry no analytics (site-runtime PRIVATE_PAGE_HEADERS), checked on the live site:
  // signed-in pages with this session and the sign-in pages with none answer no-transform, so Cloudflare adds no
  // Web Analytics beacon, and the Worker still compresses them.
  test(
    "signed-in and sign-in pages carry no Web Analytics and are still compressed",
    { tag: "@live" },
    async ({ page, playwright, baseURL }) => {
      const anonymous = await playwright.request.newContext({ baseURL });
      const pages = [
        ...["/today", "/library", "/settings"].map((path) => ({ path, request: page.request })),
        ...["/login", "/signup"].map((path) => ({ path, request: anonymous })),
      ];
      for (const { path, request } of pages) {
        const res = await request.get(path, { maxRedirects: 0 });
        expect(res.status(), path).toBe(200);
        expect(res.headers()["cache-control"], path).toContain("no-transform");
        expect(res.headers()["content-encoding"], path).toMatch(/^(br|gzip)$/);
        expect(await res.text(), path).not.toContain("beacon.min.js");
      }
      await anonymous.dispose();
    },
  );
});
