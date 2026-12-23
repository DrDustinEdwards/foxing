import type { RouteConfigEntry } from "@react-router/dev/routes";
import { expect, it } from "vitest";
import routes from "../app/routes";

// A private page sends PRIVATE_PAGE_HEADERS (linkPageHeaders and ROOM_PAGE_HEADERS spread them) and carries no Web
// Analytics beacon. Every page leaves with no-transform, so the edge adds no beacon anywhere and root.tsx writes it,
// except where a matched route, the page or a layout around it, says `privatePage`. A route that takes the headers and
// has no such handle would be counted, so the two are checked together.
const sources = import.meta.glob<string>("../app/routes/**/*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The routes that send the private headers, each with whether it is marked. */
const senders = (list: RouteConfigEntry[], inPrivate = false): [string, boolean][] =>
  list.flatMap(({ file, children = [] }) => {
    const source = sources[`../app/${file}`] ?? "";
    const marked =
      inPrivate || /export const handle = \{[^}]*privatePage: true[^}]*\}/.test(source);
    return [
      ...(/PRIVATE_PAGE_HEADERS|ROOM_PAGE_HEADERS|linkPageHeaders/.test(source)
        ? [[file, marked] as [string, boolean]]
        : []),
      ...senders(children, marked),
    ];
  });

it("every route that sends the private headers is marked privatePage", () => {
  const found = senders(routes);
  expect(found.length).toBeGreaterThan(0);
  expect(found.filter(([, marked]) => !marked)).toEqual([]);
});
