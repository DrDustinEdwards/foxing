import type { RouteConfigEntry } from "@react-router/dev/routes";
import { NEVER_PREFETCH, speculationRules } from "@dustinedwards/site-runtime/prefetch";
import { describe, expect, it } from "vitest";
import { NO_PREFETCH } from "../app/lib/prefetch";
import routes from "../app/routes";

const pathsIn = (entries: RouteConfigEntry[]): string[] =>
  entries.flatMap((e) => [...(e.path ? [`/${e.path}`] : []), ...pathsIn(e.children ?? [])]);

describe("the hover prefetch", () => {
  it("leaves out every private page", () => {
    const layout = routes.find((r) => r.file === "routes/private.tsx");
    const pages = pathsIn(layout?.children ?? []).map((p) => p.replace(/:\w+\??/g, "x"));
    expect(pages.length).toBeGreaterThan(40);
    const rules = [...NEVER_PREFETCH, ...NO_PREFETCH].map((rule) => new RegExp(`^${rule}(/|$)`));
    // A book's talk hangs under /books: its one link is in a box marked data-no-prefetch.
    const left = pages.filter((page) => !rules.some((rule) => rule.test(page)));
    expect(left).toEqual(["/books/x/talk", "/books/x/talk/t/x"]);
  });

  it("is a list site-runtime takes, so the rules file is served", () => {
    expect(() => speculationRules({ exclude: NO_PREFETCH })).not.toThrow();
  });
});
