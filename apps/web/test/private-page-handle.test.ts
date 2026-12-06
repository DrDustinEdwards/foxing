import { describe, expect, it } from "vitest";

// A private page sends PRIVATE_PAGE_HEADERS (linkPageHeaders spreads them) and carries no Web Analytics beacon. Every
// page leaves with no-transform, so the edge adds no beacon anywhere and root.tsx writes it, except where a matched
// route says `privatePage`. A route that takes the headers and forgets the handle would be counted, so the two are
// checked together.
const sources = import.meta.glob<string>("../app/routes/**/*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("private pages", () => {
  it("every route that sends PRIVATE_PAGE_HEADERS says privatePage in its handle", () => {
    const privateRoutes = Object.entries(sources).filter(([, source]) =>
      /PRIVATE_PAGE_HEADERS|linkPageHeaders/.test(source),
    );
    expect(privateRoutes.length).toBeGreaterThan(0);
    const unmarked = privateRoutes
      .filter(([, source]) => !/export const handle = \{[^}]*privatePage: true[^}]*\}/.test(source))
      .map(([file]) => file);
    expect(unmarked).toEqual([]);
  });
});
