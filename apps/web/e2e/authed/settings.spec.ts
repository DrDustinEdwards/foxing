import { expect, test } from "@playwright/test";

test("a changed profile visibility is confirmed and lasts through a reload", async ({ page }) => {
  await page.goto("/settings", { waitUntil: "networkidle" });
  const publicProfile = page.getByRole("switch", { name: /public profile/i });
  const save = async (on: string) => {
    if ((await publicProfile.getAttribute("aria-checked")) !== on) await publicProfile.click();
    await page.getByRole("button", { name: /save visibility/i }).click();
    await expect(page.getByRole("status").filter({ hasText: /saved/i })).toBeVisible();
    await page.reload({ waitUntil: "networkidle" });
    await expect(publicProfile).toHaveAttribute("aria-checked", on);
  };
  try {
    await save("false");
  } finally {
    // The Plus account's specs read this profile, so it stays public.
    await save("true");
  }
});
