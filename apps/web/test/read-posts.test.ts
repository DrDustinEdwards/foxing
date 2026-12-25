import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { Muted } from "../app/components/reads/posts";

it("the muted notice says nothing to someone not muted, or when an older API leaves the time out", () => {
  const shown = (until?: number | null) => renderToString(createElement(Muted, { until }));
  expect([shown(null), shown(undefined)]).toEqual(["", ""]);
  expect(shown(Date.UTC(2027, 0, 5))).toContain("The leaders muted you");
});
