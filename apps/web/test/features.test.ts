import type { RouteConfigEntry } from "@react-router/dev/routes";
import { describe, expect, it } from "vitest";
import { FEATURE_SECTIONS, NOT_FEATURES, NOT_OPEN } from "../app/lib/features";
import routes from "../app/routes";

function paths(entries: RouteConfigEntry[], prefix = ""): string[] {
  return entries.flatMap((e) => {
    const path = e.path ? `${prefix}${e.path}` : prefix.replace(/\/$/, "");
    return [...(e.path ? [path] : []), ...paths(e.children ?? [], e.path ? `${path}/` : prefix)];
  });
}

describe("the features list", () => {
  const listed = [...FEATURE_SECTIONS.flatMap((s) => s.items), ...NOT_OPEN].flatMap((f) => f.pages);
  const pages = paths(routes);
  const skipped = (p: string) =>
    NOT_FEATURES.some((n) => (n.endsWith("/*") ? p.startsWith(n.slice(0, -1)) : n === p));

  it("accounts for every page", () => {
    expect(pages.filter((p) => !listed.includes(p) && !skipped(p))).toEqual([]);
  });

  it("keeps what is not open off the readers' list", () => {
    const open = FEATURE_SECTIONS.flatMap((s) => s.items).flatMap((f) => f.pages);
    expect(NOT_OPEN.flatMap((f) => f.pages).filter((p) => open.includes(p))).toEqual([]);
  });

  it("names only pages that exist", () => {
    expect(listed.filter((p) => !pages.includes(p))).toEqual([]);
  });
});
