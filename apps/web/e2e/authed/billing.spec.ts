import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "../helpers";
import { d1 } from "../passkey";

// The Plus offer on /settings, driven through the visible UI with the real login fixture. The
// e2e account is free tier. Plus is offered only once it can be bought (the Stripe settings are
// set), which a local server says it cannot with E2E_PLUS_OPEN=false: anywhere else a missing offer
// is a lost setting, and fails. The spec opens Stripe's checkout page and stops there, paying nothing: only Stripe can say whether it still takes the request Foxing sends (a
// field Stripe had removed failed every checkout on 2026-12-22, and no test with a stand-in for
// Stripe could see it). An unpaid checkout page closes itself in half an hour.
test.describe("Plus offer (signed in, free tier)", () => {
  // The unpaid checkout's order goes with the test, and no other: nothing in the app deletes one, and Stripe's later word that the
  // page expired finds no order and changes nothing.
  let orderId: string | null = null;
  test.afterEach(() => {
    if (!orderId) return;
    if (!/^[\w-]+$/.test(orderId)) throw new Error(`${orderId} cannot go into the SQL.`);
    d1(
      `DELETE FROM orders WHERE id = '${orderId}' AND kind = 'plus' AND status = 'pending' ` +
        "AND NOT EXISTS (SELECT 1 FROM order_payments p WHERE p.order_id = orders.id);",
    );
  });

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
    // Read on its way through: the page leaves for Stripe as soon as it has the answer.
    await page.route("**/api/v1/billing/checkout", async (route) => {
      const response = await route.fetch();
      if (response.ok()) ({ orderId } = (await response.json()) as { orderId: string });
      await route.fulfill({ response });
    });
    await page.getByRole("button", { name: /start free .* trial/i }).click();
    await page.waitForURL((url) => url.hostname === "checkout.stripe.com");
  });
});
