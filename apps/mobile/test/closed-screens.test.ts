import { existsSync, readFileSync } from "node:fs";
import { isOpen } from "@foxing/client/not-open";
import { describe, expect, it } from "vitest";
import { CLOSED_SCREENS, SCREEN_PAGES, screenOpen } from "../lib/closed-screens";

const app = new URL("../app/", import.meta.url);
const webRoutes = readFileSync(new URL("../../web/app/routes.ts", import.meta.url), "utf8");

describe("the screens that open with a web page", () => {
  it("are real screens, each named for a real page", () => {
    for (const [screen, page] of Object.entries(SCREEN_PAGES)) {
      expect(existsSync(new URL(`${screen}.tsx`, app)), screen).toBe(true);
      expect(webRoutes, page).toContain(`route("${page}",`);
    }
  });

  it("are shut, and left out of lists of links, for as long as the page is", () => {
    for (const [screen, page] of Object.entries(SCREEN_PAGES))
      expect(CLOSED_SCREENS.includes(screen), screen).toBe(!isOpen(page));
    expect(screenOpen("/writers")).toBe(isOpen("writers"));
    expect(screenOpen("/botm")).toBe(isOpen("book-of-the-month"));
    expect(screenOpen("/writer-page")).toBe(isOpen("write/page"));
    expect(screenOpen("/vocabulary")).toBe(true);
  });
});
