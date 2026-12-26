// The Chrome extension's specs run it as Chrome does: the built package, loaded into a browser of its own. Chromium loads an
// extension only into a lasting profile, so each test gets a new one. The package is built for the tests: it takes FOXING for
// foxing.app, a small server here that answers as Foxing's API would, and has the pages the specs stand in for allowed from the start.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type BrowserContext, chromium, expect, type Page, test as base } from "@playwright/test";

const PORT = 4174;
export const FOXING = `http://localhost:${PORT}`;

const ALLOWED = ["www.amazon.com", "www.goodreads.com", "bookshop.org", "read.amazon.com"].flatMap(
  (host) => ["--allow", `https://${host}/*`],
);

interface Asked {
  method: string;
  path: string;
  body: unknown;
}

/**
 * What stands in for foxing.app: `answers` maps "GET /api/v1/me" to its JSON, or to a function of what was sent, and `asked` is
 * every request. A request with no answer is refused as one from a reader who is not signed in.
 */
export interface FakeFoxing {
  answers: Record<string, unknown>;
  asked: Asked[];
}

interface Fixtures {
  context: BrowserContext;
  extensionUrl: string;
  foxing: FakeFoxing;
}

export const test = base.extend<Fixtures, { pack: string }>({
  pack: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads a fixture's needs from this pattern.
    async ({}, provide) => {
      const out = mkdtempSync(join(tmpdir(), "foxing-extension-"));
      execFileSync(
        process.execPath,
        ["scripts/build-extension.mjs", "--site", FOXING, "--out", out, ...ALLOWED],
        { cwd: fileURLToPath(new URL("../..", import.meta.url)), stdio: "ignore" },
      );
      await provide(out);
      rmSync(out, { recursive: true, force: true });
    },
    { scope: "worker" },
  ],
  // oxlint-disable-next-line no-empty-pattern -- as above.
  foxing: async ({}, provide) => {
    const fake: FakeFoxing = { answers: {}, asked: [] };
    const server = createServer((request, answer) => {
      let sent = "";
      request.on("data", (part: Buffer) => (sent += part.toString()));
      request.on("end", () => {
        const path = request.url ?? "";
        const body: unknown = sent ? JSON.parse(sent) : null;
        fake.asked.push({ method: request.method ?? "", path, body });
        const answered = fake.answers[`${request.method} ${path}`];
        const found =
          typeof answered === "function"
            ? (answered as (sent: unknown) => unknown)(body)
            : answered;
        answer.writeHead(found === undefined ? 401 : 200, { "Content-Type": "application/json" });
        answer.end(
          JSON.stringify(found ?? { error: { code: "unauthorized", message: "Sign in" } }),
        );
      });
    });
    await new Promise<void>((ready) => server.listen(PORT, ready));
    await provide(fake);
    await new Promise((closed) => server.close(closed));
  },
  context: async ({ launchOptions, pack }, provide) => {
    const context = await chromium.launchPersistentContext("", {
      ...launchOptions,
      channel: "chromium",
      args: [`--disable-extensions-except=${pack}`, `--load-extension=${pack}`],
    });
    // A new reader is shown their shelf in a tab of its own. It is closed here, so it never takes the front from a test's page.
    const shown = (): Page | undefined =>
      context.pages().find((p) => p.url().includes("/reader.html"));
    await expect.poll(() => !!shown()).toBe(true);
    await shown()!.close();
    await provide(context);
    await context.close();
  },
  /** The address of the extension's own pages. */
  extensionUrl: async ({ context }, provide) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    await provide(`chrome-extension://${new URL(worker.url()).host}`);
  },
});

export { expect };
