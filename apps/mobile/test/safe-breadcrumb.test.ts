import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { safeBreadcrumb, safeEvent } from "../lib/safe-breadcrumb";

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
  ["https://foxing.app/api/v1/join/SECRET1", "https://foxing.app/api/v1/join/code"],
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

test.each(["error", "transaction"])(
  "an %s is sent without console lines or a request's query",
  (kind) => {
    const event = {
      type: kind === "transaction" ? ("transaction" as const) : undefined,
      breadcrumbs: [
        { category: "console", message: "a private note" },
        { category: "http", data: { url: "https://foxing.app/api/v1/search?q=secret" } },
      ],
    };
    expect(safeEvent(event)).toEqual({
      type: event.type,
      breadcrumbs: [{ category: "http", data: { url: "https://foxing.app/api/v1/search" } }],
    });
  },
);

test("a trace's spans lose an invite's code and a request's query", () => {
  const sent = safeEvent({
    spans: [
      {
        description: "GET https://foxing.app/api/v1/join/SECRET1",
        data: { url: "https://foxing.app/api/v1/search?q=secret", "http.query": "q=secret" },
      },
    ],
  });
  expect(sent.spans).toEqual([
    {
      description: "GET https://foxing.app/api/v1/join/code",
      data: { url: "https://foxing.app/api/v1/search" },
    },
  ]);
});

test("Sentry cleans errors and traces: beforeSend alone never sees a trace", () => {
  const layout = readFileSync(new URL("../app/_layout.tsx", import.meta.url), "utf8");
  expect(layout).toContain("beforeSend: safeEvent,");
  expect(layout).toContain("beforeSendTransaction: safeEvent,");
});
