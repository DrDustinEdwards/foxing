import type { RouteConfigEntry } from "@react-router/dev/routes";
import { describe, expect, it } from "vitest";
import { isOpen, NOT_OPEN } from "@foxing/client/not-open";
import { FEATURE_SECTIONS, NOT_FEATURES } from "../app/lib/features";
import routes from "../app/routes";

function paths(entries: RouteConfigEntry[], prefix = ""): string[] {
  return entries.flatMap((e) => {
    const path = e.path ? `${prefix}${e.path}` : prefix.replace(/\/$/, "");
    return [...(e.path ? [path] : []), ...paths(e.children ?? [], e.path ? `${path}/` : prefix)];
  });
}

describe("the features list", () => {
  const shown = FEATURE_SECTIONS.flatMap((s) => s.items).flatMap((f) => f.pages);
  const closed = NOT_OPEN.flatMap((f) => f.pages);
  const listed = [...shown, ...closed];
  const pages = paths(routes);
  const covers = (n: string, p: string) =>
    n.endsWith("/*") ? p.startsWith(n.slice(0, -1)) : n === p;
  const skipped = (p: string) => NOT_FEATURES.some((n) => covers(n, p));

  it("accounts for every page", () => {
    expect(pages.filter((p) => !listed.includes(p) && !skipped(p))).toEqual([]);
  });

  it("shows no page that is not open yet", () => {
    expect(closed.filter((p) => shown.includes(p))).toEqual([]);
  });

  it("answers whether a page is open, for the pages that offer it", () => {
    expect(isOpen("books")).toBe(true);
    expect(closed.filter(isOpen)).toEqual([]);
  });

  it("names only pages that exist", () => {
    expect(listed.filter((p) => !pages.includes(p))).toEqual([]);
    expect(NOT_FEATURES.filter((n) => !pages.some((p) => covers(n, p)))).toEqual([]);
  });
});
