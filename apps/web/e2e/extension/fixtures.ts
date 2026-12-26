// The Chrome extension's specs run it as Chrome does: the built package (`npm run build:extension`, into extension/dist), loaded
// into a browser of its own. Chromium loads an extension only into a lasting profile, so each test gets a new one.
import { fileURLToPath } from "node:url";
import { type BrowserContext, chromium, test as base } from "@playwright/test";

const PACKAGE = fileURLToPath(new URL("../../extension/dist", import.meta.url));

export const test = base.extend<{ context: BrowserContext; extensionUrl: string }>({
  context: async ({ launchOptions }, provide) => {
    const context = await chromium.launchPersistentContext("", {
      ...launchOptions,
      channel: "chromium",
      args: [`--disable-extensions-except=${PACKAGE}`, `--load-extension=${PACKAGE}`],
    });
    await provide(context);
    await context.close();
  },
  /** The address of the extension's own pages. */
  extensionUrl: async ({ context }, provide) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    await provide(`chrome-extension://${new URL(worker.url()).host}`);
  },
});

export { expect } from "@playwright/test";
