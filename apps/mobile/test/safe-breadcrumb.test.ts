import { expect, test } from "vitest";
import { safeBreadcrumb } from "../lib/safe-breadcrumb";

test("console output never reaches Sentry", () => {
  expect(safeBreadcrumb({ category: "console", message: "a private note" })).toBeNull();
});

test.each([
  ["https://foxing.app/api/v1/search?q=my+secret+book", "https://foxing.app/api/v1/search"],
  [
    "https://foxing.app/api/v1/push/ExponentPushToken%5Babc%5D",
    "https://foxing.app/api/v1/push/token",
  ],
  ["https://foxing.app/api/v1/library", "https://foxing.app/api/v1/library"],
])("a request to %s is kept as %s", (url, kept) => {
  const crumb = safeBreadcrumb({
    category: "http",
    data: { url, status_code: 200, "http.query": "q=my+secret+book" },
  });
  expect(crumb?.data).toEqual({ url: kept, status_code: 200 });
});

test("a breadcrumb with no address is kept as it is", () => {
  const crumb = { category: "touch", message: "Save" };
  expect(safeBreadcrumb(crumb)).toBe(crumb);
});
