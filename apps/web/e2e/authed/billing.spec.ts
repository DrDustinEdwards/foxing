import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "../helpers";

// The Plus offer on /settings, driven through the visible UI with the real login fixture. The
// e2e account is free tier. Plus is offered only once it can be bought (the Stripe settings are
// set), which a local server says it cannot with E2E_PLUS_OPEN=false: anywhere else a missing offer
// is a lost setting, and fails. The spec opens Stripe's checkout page and stops there, paying nothing: only Stripe can say whether it still takes the request Foxing sends (a
// field Stripe had removed failed every checkout on 2026-12-22, and no test with a stand-in for
// Stripe could see it). An unpaid checkout page closes itself in half an hour.
test.describe("Plus offer (signed in, free tier)", () => {
  test("Plus is offered only when it can be bought, its paywall is accessible, and Stripe opens its checkout", async ({
    page,
  }) => {
    await page.goto("/settings", { waitUntil: "networkidle" });
    const upgrade = page.getByRole("button", { name: /upgrade to plus/i });
    if (process.env.E2E_PLUS_OPEN === "false") {
      await expect(upgrade).toHaveCount(0);
      await expect(page.getByText(/not open for sign-up yet/i)).toBeVisible();
      return;
    }
    await upgrade.click();
    await expect(page.getByRole("dialog", { name: /foxing plus/i })).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.getByRole("button", { name: /start free .* trial/i }).click();
    await page.waitForURL((url) => url.hostname === "checkout.stripe.com");
  });
});
