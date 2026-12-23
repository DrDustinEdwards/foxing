import { expect, test } from "@playwright/test";
import { handleFromMe } from "../helpers";

// Reporting another reader, through the visible controls. The report itself is answered by a stand-in so the
// live site's report list stays empty of tests; that the server files one is proven in test/safety.integration.test.ts.
test("a reader reports another reader's profile and is told it was sent", async ({
  page,
  browser,
}) => {
  const reported = await handleFromMe(page);
  const context = await browser.newContext({ storageState: "e2e/.auth/user.json" });
  const reporter = await context.newPage();
  let sent: unknown = null;
  await reporter.route(/\/api\/v1\/reports$/, (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ status: 201, contentType: "application/json", body: '{"ok":true}' });
  });

  await reporter.goto(`/u/${reported}`, { waitUntil: "networkidle" });
  // The profile's own Report, beside its name; each review below it has another.
  await reporter
    .locator("main header")
    .getByRole("button", { name: /^report /i })
    .click();
  const form = reporter.getByRole("form", { name: "Report" });
  await form.getByLabel("What is wrong?").selectOption("harassment");
  await form.getByLabel(/add a note/i).fill("Browser test");
  await form.getByRole("button", { name: /^send report$/i }).click();

  await expect(
    reporter.getByRole("status").filter({ hasText: /we will look at it/i }),
  ).toBeVisible();
  expect(sent).toMatchObject({ targetType: "profile", reason: "harassment", note: "Browser test" });
  await context.close();
});
