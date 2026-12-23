// Paying on Stripe's own checkout page, for the sandbox run (stripe-sandbox-run.mjs).
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");

/** Pays one of Stripe's hosted pages with a test card, as a person would. The form sits in a frame of js.stripe.com. */
export async function pay(url, card = "4242424242424242") {
  const proxy = process.env.HTTPS_PROXY;
  const browser = await chromium.launch({
    ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}),
    ...(proxy ? { proxy: { server: proxy, bypass: "localhost,127.0.0.1" } } : {}),
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1400 } });
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 90_000 });
    let form;
    for (let i = 0; i < 60 && !form; i++) {
      for (const frame of page.frames())
        if (
          frame !== page.mainFrame() &&
          (await frame
            .getByText("Payment method")
            .count()
            .catch(() => 0))
        )
          form = frame;
      if (!form) await page.waitForTimeout(1000);
    }
    if (!form) throw new Error("Stripe's payment form did not load.");
    const number = form.locator('input[name="number"]');
    if (!(await number.isVisible().catch(() => false)))
      await form.getByText("Card", { exact: true }).first().click();
    await number.fill(card);
    await form.locator('input[name="expiry"]').fill("12 / 34");
    await form.locator('input[name="cvc"]').fill("123");
    await form.locator('input[name="name"]').fill("Sandbox Buyer");
    const zip = form.locator('input[name="postalCode"]');
    if (await zip.isVisible().catch(() => false)) await zip.fill("78731");
    const link = form.locator('input[name="linkOptIn"]');
    if (await link.isChecked().catch(() => false)) await link.uncheck({ force: true });
    await form
      .getByRole("button", { name: /^(pay|subscribe|start trial)/i })
      .last()
      .click();
    await page.waitForURL((u) => !u.hostname.endsWith("stripe.com"), { timeout: 90_000 });
    return page.url();
  } finally {
    await browser.close();
  }
}
