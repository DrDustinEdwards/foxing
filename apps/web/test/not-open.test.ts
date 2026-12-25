// What is not open yet (NOT_OPEN, packages/client/src/not-open.ts) is offered nowhere: its page answers 404, and no menu, footer,
// search command, tracked page, or form names it. Each check reads the list, so opening a feature changes nothing here.
import { ClubFields } from "../app/components/clubs/club-fields";
import { PageShell } from "../app/components/page-shell";
import { ReadFields } from "../app/components/reads/read-fields";
import { TRACKED_PAGES } from "../app/lib/page-dates";
import { VOCABULARY_LINKS } from "../app/lib/record-links";
import { quickCommands } from "../app/lib/search-commands";
import type { NavUser } from "../app/lib/nav.server";
import routes from "../app/routes";
import { createApiClient, createFoxingQueryClient, FoxingDataProvider } from "@foxing/client";
import { isOpen, MONEY_OPEN, NOT_OPEN } from "@foxing/client/not-open";
import type { RouteConfigEntry } from "@react-router/dev/routes";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";

const closed = NOT_OPEN.flatMap((f) => f.pages);
/** The closed pages with one fixed address, as a link would name them. */
const addresses = closed.filter((p) => !p.includes(":")).map((p) => `/${p}`);

const flat = (entries: RouteConfigEntry[]): RouteConfigEntry[] =>
  entries.flatMap((e) => [e, ...flat(e.children ?? [])]);
const modules = import.meta.glob<{ loader?: (args: never) => unknown; action?: unknown }>(
  "../app/routes/*.tsx",
);

const reader: NavUser = {
  username: "reader",
  displayName: "A Reader",
  avatarUrl: null,
  subscriptionTier: "free",
  hadPlus: false,
  isAdmin: false,
  stats: { booksThisYear: 0, dayStreak: 0, highlights: 0 },
  vocabularyToMaster: 3,
};

/** The page's HTML, drawn as the server draws it for this reader. */
function html(page: ReactNode, navUser: NavUser | null = null) {
  const data = { api: createApiClient({}), queryClient: createFoxingQueryClient(), children: page };
  const Page = () => createElement(FoxingDataProvider, data);
  const router = createMemoryRouter([{ id: "root", path: "/", Component: Page }], {
    hydrationData: { loaderData: { root: { navUser, announcements: [] } } },
  });
  return renderToStaticMarkup(createElement(RouterProvider, { router }));
}

const linked = (markup: string) =>
  addresses.filter((to) => new RegExp(`href="${to}["/?#]`).test(markup));

describe("a page that is not open", () => {
  it.each(flat(routes).filter((r) => r.path && closed.includes(r.path)))(
    "answers 404: $path",
    async ({ file }) => {
      const route = await modules[`../app/${file}`]!();
      // The gate comes first, before the loader asks who is reading.
      const answer = await Promise.resolve()
        .then(() => route.loader!({} as never))
        .catch((thrown: unknown) => thrown);
      expect(answer).toBeInstanceOf(Response);
      expect((answer as Response).status).toBe(404);
      // A page that takes a form would need the same gate on its action.
      expect(route.action).toBeUndefined();
    },
  );

  it("is in no header, account menu, or footer, signed in or out", () => {
    const [out, signedIn] = [null, reader].map((who) =>
      html(createElement(PageShell, null, "page"), who),
    );
    expect(out).toContain('href="/books"');
    expect(signedIn).toContain('href="/stats"');
    expect([...linked(out!), ...linked(signedIn!)]).toEqual([]);
  });

  it("is no search command, tracked page, or record link", () => {
    const named = [
      ...quickCommands([], true, () => {}).map((c) => c.id.replace(/^go:/, "")),
      ...TRACKED_PAGES,
      ...VOCABULARY_LINKS.map((l) => l.to),
    ];
    expect(named.length).toBeGreaterThan(20);
    expect(named.filter((to) => addresses.includes(to))).toEqual([]);
  });
});

describe("a form", () => {
  it("offers a price on a read and dues on a club only once money is open", () => {
    expect(isOpen("books")).toBe(true);
    for (const form of [createElement(ReadFields, {}), createElement(ClubFields, {})])
      expect(html(form).includes('name="priceKind"')).toBe(MONEY_OPEN);
  });
});
