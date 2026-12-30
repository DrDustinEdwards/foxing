import { linkOpen } from "@foxing/client/not-open";
import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { BUSINESS_ADDRESS, BUSINESS_NAME } from "@dustinedwards/site-runtime/business";
import { Icon, iconBell, iconBook, iconLibrary, iconSearch, iconUser } from "capsomer/react/icons";
import {
  type HeaderExtra,
  type HeaderSection,
  SiteHeader,
  SiteTabs,
} from "capsomer/react/site-header";
import { useState } from "react";
import { useLocation, useRouteLoaderData } from "react-router";
import { Link, routerRenderLink } from "capsomer/react/link";
import { PALETTE_LABEL, SEARCH_BUTTON_CLASS } from "~/lib/search-commands";
import { THEME_PREF_KEY } from "~/lib/theme";
import { useSignOut } from "~/lib/use-sign-out";
import type { loader as RootLoader } from "~/root";
import { CommandPalette } from "./command-palette";
import { headerAccount } from "./nav/account-panel";
import { BOOKS_PATHS, BooksPanel, booksGroups } from "./nav/header-panels";
import { Container, FormError } from "./ui";

// The five places of Foxing, the same in the header and in a phone's tab bar: Today, Discover, Library,
// Clubs, and Me. Friends and the feed live under Me, paid reads beside the clubs, and picks, awards,
// and Book of the Month inside Discover. The footer alone links the Journal.
const TODAY = { id: "today", href: "/today", label: "Today" };
const LIBRARY = { id: "library", href: "/library", label: "Library" };
const CLUBS = { id: "clubs", href: "/clubs", label: "Clubs" };
const ME = { id: "me", href: "/me", label: "Me" };
const LIBRARY_PATHS = [LIBRARY.href, "/shelves", "/import"];
const CLUB_PATHS = ["/clubs", "/reads"];
const ME_PATHS = [
  "/me",
  "/write",
  "/feed",
  "/people",
  "/stats",
  "/goals",
  "/year",
  "/diary",
  "/lists",
  "/highlights",
  "/commonplace",
  "/vocabulary",
  "/settings",
  "/messages",
  "/notifications",
];
/** With the reader's own profile, which only a signed-in page can name. */
const mePaths = (username: string) => [...ME_PATHS, `/u/${username}`];
const SPEECH_ICON = "M4 5h16v11H9l-5 4z";

const isCurrent = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);
const inAny = (pathname: string, paths: readonly string[]) =>
  paths.some((p) => isCurrent(pathname, p));

const SEARCH_ICON = <Icon d={iconSearch} />;
const BELL_ICON = <Icon d={iconBell} />;
const TABS = [
  { ...TODAY, icon: <Icon d={iconBook} />, paths: [TODAY.href] },
  { href: "/books", label: "Discover", icon: <Icon d={iconSearch} />, paths: BOOKS_PATHS },
  { ...LIBRARY, icon: <Icon d={iconLibrary} />, paths: LIBRARY_PATHS },
  { ...CLUBS, icon: <Icon d={SPEECH_ICON} />, paths: CLUB_PATHS },
  { ...ME, icon: <Icon d={iconUser} /> },
];
function SiteNav() {
  const data = useRouteLoaderData<typeof RootLoader>("root");
  const user = data?.navUser ?? null;
  const { pathname } = useLocation();
  const out = useSignOut();

  const link = (
    section: { id: string; href: string; label: string },
    paths: readonly string[],
  ) => ({ ...section, current: inAny(pathname, paths) });
  const discover: HeaderSection = {
    id: "books",
    label: user ? "Discover" : "Books",
    current: inAny(pathname, BOOKS_PATHS),
    groups: booksGroups(Boolean(user)),
    panel: <BooksPanel signedIn={Boolean(user)} />,
  };
  const sections: HeaderSection[] = user
    ? [
        link(TODAY, [TODAY.href]),
        discover,
        link(LIBRARY, LIBRARY_PATHS),
        link(CLUBS, CLUB_PATHS),
        link(ME, mePaths(user.username)),
      ]
    : [
        discover,
        link(CLUBS, CLUB_PATHS),
        link({ id: "pricing", href: "/pricing", label: "Pricing" }, ["/pricing"]),
      ];

  const extras: HeaderExtra[] = [
    {
      id: "search",
      label: PALETTE_LABEL,
      className: SEARCH_BUTTON_CLASS,
      icon: SEARCH_ICON,
      keys: "Ctrl K",
      onClick: () => window.dispatchEvent(new CustomEvent("foxing:search-open")),
    },
    user
      ? { id: "notifications", label: "Notifications", icon: BELL_ICON, href: "/notifications" }
      : { id: "join", label: "Start reading", kind: "button", href: "/books" },
  ];

  return (
    <>
      <SiteHeader
        logo={{
          href: user ? "/today" : "/",
          label: "Foxing",
          wordmark: (
            <span className="fx-wordmark" aria-hidden="true">
              Foxing
            </span>
          ),
        }}
        links="center"
        sections={sections}
        extras={extras}
        themePrefKey={THEME_PREF_KEY}
        account={user ? headerAccount(user, out.pending, out.signOut) : undefined}
        signIn={user ? undefined : { href: SIGN_IN_PATH }}
        skipTo="#main"
        renderLink={routerRenderLink}
      />
      {out.error ? (
        <Container>
          <FormError error={out.error} />
        </Container>
      ) : null}
      <CommandPalette />
      {/* On a page that does not hydrate (root.tsx), the header island wires this header and the
          search palette (islands/header.ts). */}
      <span hidden data-island="header" />
    </>
  );
}

function SiteFooter({ username }: { username: string | undefined }) {
  const [year] = useState(() => new Date().getFullYear());
  return (
    <footer className="fx-footer">
      <Container className="fx-footer-cols">
        <div className="cap-stack fx-footer-brand" data-gap="4" data-align="start">
          <p className="fx-footer-motto">Just Finish the Foxing Book</p>
          <p className="cap-text measure-xs" data-size="small" data-tone="dim">
            Some text on Foxing, such as book descriptions, may be written with AI help.
          </p>
          <Link to="/about" className="fx-footer-link">
            About
          </Link>
        </div>
        <FooterCol
          title="Browse"
          links={[
            { to: "/books", label: "All books" },
            { to: "/awards", label: "Award winners" },
            { to: "/search", label: "Search" },
          ]}
        />
        <FooterCol
          title="Reading"
          links={[
            { to: "/picks", label: "Celebrity picks" },
            { to: "/book-of-the-month", label: "Book of the Month" },
            { to: "/journal", label: "The Journal" },
          ]}
        />
        <FooterCol
          title="Using Foxing"
          links={[
            { to: "/features", label: "What Foxing does" },
            { to: "/pricing", label: "Pricing" },
            { to: "/compare", label: "Compare apps" },
            { to: "/guide", label: "Web guide" },
            { to: "/app-guide", label: "App guide" },
            { to: "/extension", label: "Foxing for Chrome" },
            { to: "/foxing-reader", label: "Foxing Reader for Grok" },
          ]}
        />
        <FooterCol
          title="Account"
          links={
            username
              ? [
                  { to: `/u/${username}`, label: "Your profile" },
                  { to: "/settings", label: "Settings" },
                ]
              : [
                  { to: SIGN_IN_PATH, label: "Sign in" },
                  { to: "/signup", label: "Create account" },
                ]
          }
        />
        <FooterCol
          title="Legal"
          links={[
            { to: "/privacy", label: "Privacy" },
            { to: "/terms", label: "Terms" },
            { to: "/accessibility", label: "Accessibility" },
            { to: "/support", label: "Support" },
          ]}
        />
      </Container>
      <Container className="fx-footer-base">
        <p>
          &copy; {year} {BUSINESS_NAME}. {BUSINESS_ADDRESS}
        </p>
        {username ? null : (
          <p className="fx-head fx-footer-giant" aria-hidden="true">
            Foxing
          </p>
        )}
      </Container>
    </footer>
  );
}

function FooterCol({
  title,
  links,
}: {
  title: string;
  links: Array<{ to: string; label: string }>;
}) {
  return (
    <div className="cap-stack" data-gap="4">
      <p className="group-label">{title}</p>
      <ul className="cap-stack" data-gap="3">
        {links
          .filter((l) => linkOpen(l.to))
          .map((l) => (
            <li key={l.to}>
              <Link to={l.to} className="fx-footer-link">
                {l.label}
              </Link>
            </li>
          ))}
      </ul>
    </div>
  );
}

/** The path each announcement is drawn on; a banner is on every page. */
const PLACES = { banner: /^/, home: /^\/(today)?$/, journal: /^\/journal$/ };

function Announcements() {
  const all = useRouteLoaderData<typeof RootLoader>("root")?.announcements ?? [];
  const { pathname } = useLocation();
  const here = all.filter((a) => PLACES[a.placement].test(pathname));
  return here.length ? (
    <Container className="cap-stack py-3">
      {here.map((a) => (
        <p key={a.id} className="cap-banner" data-tone="info">
          <b>{a.title}</b> {a.body}{" "}
          {a.linkUrl && (
            <a href={a.linkUrl} className="link">
              {a.linkLabel}
            </a>
          )}
        </p>
      ))}
    </Container>
  ) : null;
}

export function PageShell({ children }: { children: React.ReactNode }) {
  const data = useRouteLoaderData<typeof RootLoader>("root");
  const username = data?.navUser?.username;
  const { pathname } = useLocation();
  return (
    <>
      <SiteNav />
      <main id="main" className="fx-main" tabIndex={-1}>
        <Announcements />
        {children}
      </main>
      <SiteFooter username={username} />
      {username ? (
        <SiteTabs
          label="Your Foxing"
          renderLink={routerRenderLink}
          tabs={TABS.map((t) => ({
            href: t.href,
            label: t.label,
            icon: t.icon,
            current: inAny(pathname, t.paths ?? mePaths(username)),
          }))}
        />
      ) : null}
    </>
  );
}
