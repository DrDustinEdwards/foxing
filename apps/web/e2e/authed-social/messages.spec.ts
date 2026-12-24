import { type Browser, type Page, expect, test } from "@playwright/test";
import { ensureRead } from "./shared-read";

// One message each way between two readers who share a read: A (the Plus account) and B (the member). Each turns messages on through the visible switch (with the 18-or-older box if the account has not
// answered it), A writes, B accepts and answers, and each deletes what they wrote and turns messages off again.

async function readerPage(browser: Browser, storageState: string): Promise<Page> {
  const ctx = await browser.newContext({ storageState });
  return ctx.newPage();
}

async function read<T>(page: Page, path: string): Promise<T> {
  const res = await page.request.get(`/api/v1${path}`);
  expect(res.ok(), `GET ${path} answered ${res.status()}`).toBe(true);
  return res.json();
}

/** Opens a page and waits until it answers: a button pressed before the page's script is running does nothing. */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: "networkidle" });
}

async function turnOn(page: Page): Promise<void> {
  await open(page, "/messages");
  const on = page.getByRole("button", { name: "Turn messages on" });
  const off = page.getByRole("button", { name: "Turn them off" });
  await expect(on.or(off)).toBeVisible();
  if (await on.isVisible()) {
    const adult = page.getByRole("checkbox", { name: /18 or older/i });
    if (await adult.isVisible()) await adult.check();
    await on.click();
  }
  await expect(off).toBeVisible();
}

async function answer(page: Page, body: string): Promise<void> {
  await page.getByRole("textbox", { name: /message|answer/i }).fill(body);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("list", { name: "Messages" }).getByText(body)).toBeVisible();
}

/** Deletes what this test wrote on this reader's side, in this run and in any run that failed before its end. */
async function deleteOwn(page: Page): Promise<void> {
  const mine = page
    .getByRole("listitem")
    .filter({ hasText: /Hello from the live test|And hello back/ })
    .filter({ has: page.getByRole("button", { name: "Delete", exact: true }) });
  for (let left = await mine.count(); left > 0; left--) {
    await mine.first().getByRole("button", { name: "Delete", exact: true }).click();
    await expect(mine).toHaveCount(left - 1);
  }
}

/** B's user id, once the test has it: the clean-up finds the conversation by it. */
let bId = "";

// Whatever failed, each side deletes what it wrote and turns messages off again.
test.afterEach(async ({ browser }) => {
  if (!bId) return;
  const a = await readerPage(browser, "e2e/.auth/plus.json");
  const b = await readerPage(browser, "e2e/.auth/social-b.json");
  const { conversationId } = await read<{ conversationId: string | null }>(
    a,
    `/messages/with/${bId}`,
  );
  for (const page of [a, b]) {
    if (conversationId) {
      await open(page, `/messages/${conversationId}`);
      await deleteOwn(page);
    }
    await open(page, "/messages");
    const off = page.getByRole("button", { name: "Turn them off" });
    const on = page.getByRole("button", { name: "Turn messages on" });
    await expect(on.or(off)).toBeVisible();
    if (await off.isVisible()) await off.click();
    await expect(on).toBeVisible();
    await page.context().close();
  }
  bId = "";
});

test("A writes to B, B accepts and answers, and both delete", async ({ browser }) => {
  test.setTimeout(120_000);
  await ensureRead(browser);
  const a = await readerPage(browser, "e2e/.auth/plus.json");
  const b = await readerPage(browser, "e2e/.auth/social-b.json");
  const { user } = await read<{ user: { id: string } }>(b, "/me");
  bId = user.id;
  await turnOn(a);
  await turnOn(b);

  const before = await read<{ bar: string | null; conversationId: string | null }>(
    a,
    `/messages/with/${user.id}`,
  );
  const hello = `Hello from the live test ${new Date().toUTCString()}.`;
  // A request a failed run left unanswered bars a second message: B answers that one instead.
  const waiting = before.bar === "waiting";
  if (!waiting) {
    await open(a, `/messages?to=${encodeURIComponent(user.id)}`);
    await a.getByRole("textbox", { name: /your .*message/i }).fill(hello);
    await a.getByRole("button", { name: /^send( request)?$/i }).click();
    await a.waitForURL(/\/messages\/[^/?]+$/);
  }
  const id = before.conversationId ?? a.url().split("/").pop()!;

  await open(b, `/messages/${id}`);
  if (!waiting) await expect(b.getByText(hello)).toBeVisible();
  const accept = b.getByRole("button", { name: "Accept" });
  if (await accept.isVisible()) {
    await accept.click();
    await expect(accept).toHaveCount(0);
  }
  const reply = `And hello back ${new Date().toUTCString()}.`;
  await answer(b, reply);

  await open(a, `/messages/${id}`);
  await expect(a.getByText(reply)).toBeVisible();
  await a.context().close();
  await b.context().close();
});
