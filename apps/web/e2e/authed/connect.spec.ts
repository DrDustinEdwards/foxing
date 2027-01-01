import { expect, test } from "@playwright/test";
import { signInThroughLogin } from "../passkey";

test("a reader connects an assistant with a key, and turning it off stops it at once", async ({
  page,
  playwright,
  baseURL,
}) => {
  // The page asks for a sign-in from the last 10 minutes, and the setup's may be older by now.
  await signInThroughLogin(page, process.env.E2E_EMAIL!, baseURL!);
  await page.goto("/connect", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Get my key" }).click();
  const key = await page.getByRole("textbox", { name: "Your key" }).inputValue();

  // The assistant's own requests: no cookie, only the key.
  const assistant = await playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: { Authorization: `Bearer ${key}` },
    storageState: { cookies: [], origins: [] },
  });
  const shelf = () => assistant.get("/api/v1/library?status=reading");
  try {
    expect((await shelf()).status()).toBe(200);
    expect((await assistant.get("/api/v1/me")).status()).toBe(403);
  } finally {
    await page.goto("/settings", { waitUntil: "networkidle" });
    const row = page.getByRole("listitem").filter({ hasText: /last used/i });
    await row
      .getByRole("button", { name: /turn off grok/i })
      .first()
      .click();
    await expect(page.getByText("Nothing is connected.")).toBeVisible();
  }
  expect((await shelf()).status()).toBe(401);
  await assistant.dispose();
});
