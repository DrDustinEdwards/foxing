import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { BUSINESS_ADDRESS, BUSINESS_NAME } from "@dustinedwards/site-runtime/business";
import { Icon, iconBell, iconSearch } from "capsomer/react/icons";
import {
  type HeaderExtra,
  type HeaderSection,
  SiteHeader,
  SiteTabs,
} from "capsomer/react/site-header";
import { Banner } from "capsomer/react/banner";
import { useState } from "react";
import { useLocation, useRouteLoaderData } from "react-router";
import { Link, routerRenderLink } from "capsomer/react/link";
import { SEARCH_BUTTON_CLASS, SEARCH_BUTTON_LABEL } from "~/lib/search-commands";
import { THEME_PREF_KEY } from "~/lib/theme";
import { useSignOut } from "~/lib/use-sign-out";
import type { loader as RootLoader } from "~/root";
import { CommandPalette } from "./command-palette";
import { headerAccount } from "./nav/account-panel";
import { BOOKS_PATHS, BooksPanel, booksGroups } from "./nav/header-panels";
import { Container, FormError } from "./ui";

// The signed-in menu is the reader's own first (their day, their books, finding a book), then the people they read with.
// Friends is the feed and People; picks, awards, and Book of the Month are inside Books.
const TODAY = { id: "today", href: "/today", label: "Today" };
const LIBRARY = { id: "library", href: "/library", label: "Library" };
const CLUBS = { id: "clubs", href: "/clubs", label: "Clubs" };
const WITH_OTHERS = [
  CLUBS,
  { id: "friends", href: "/feed", label: "Friends" },
  { id: "reads", href: "/reads", label: "Reads" },
];
// The small-screen tab bar.
const TABS = [
  TODAY,
  { href: "/books", label: "Books" },
  LIBRARY,
  CLUBS,
  { href: "/me", label: "Me" },
];

const isCurrent = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

const SEARCH_ICON = <Icon d={iconSearch} />;
const BELL_ICON = <Icon d={iconBell} />;

function SiteNav() {
  const data = useRouteLoaderData<typeof RootLoader>("root");
  const user = data?.navUser ?? null;
  const { pathname } = useLocation();
  const out = useSignOut();

  const link = (s: { id: string; href: string; label: string }) => ({
    ...s,
    current: isCurrent(pathname, s.href),
  });
  const sections: HeaderSection[] = [
    ...(user ? [TODAY, LIBRARY].map(link) : []),
    {
      id: "books",
      label: "Books",
      current: BOOKS_PATHS.some((p) => isCurrent(pathname, p)),
      groups: booksGroups(Boolean(user)),
      panel: <BooksPanel signedIn={Boolean(user)} />,
    },
    ...(user
      ? WITH_OTHERS.map((s) => ({
          ...link(s),
          current:
            isCurrent(pathname, s.href) || (s.id === "friends" && isCurrent(pathname, "/people")),
        }))
      : []),
    link({ id: "journal", href: "/journal", label: "Journal" }),
  ];

  const extras: HeaderExtra[] = [
    {
      id: "search",
      label: SEARCH_BUTTON_LABEL,
      className: SEARCH_BUTTON_CLASS,
      icon: SEARCH_ICON,
      keys: "Ctrl K",
      onClick: () => window.dispatchEvent(new CustomEvent("foxing:search-open")),
    },
    user
      ? { id: "notifications", label: "Notifications", icon: BELL_ICON, href: "/notifications" }
      : { id: "join", label: "Join free", kind: "button", href: "/signup" },
  ];

  return (
    <>
      <SiteHeader
        logo={{
          href: user ? "/today" : "/",
          label: "Foxing",
          mark: (
            <span className="fx-logo-mark" aria-hidden="true">
              🦊
            </span>
          ),
          wordmark: (
            <span className="fx-wordmark" aria-hidden="true">
              Foxing
            </span>
          ),
        }}
        links="center"
        translucent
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
          <div className="cap-stack" data-gap="3" data-align="start">
            <Link to="/" className="fx-footer-mark">
              <span aria-hidden="true">🦊</span>
              <span>Foxing</span>
            </Link>
            <p className="fx-footer-motto">reading, together.</p>
          </div>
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
            { to: "/writers", label: "Writers" },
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
            { to: "/compare", label: "Compare apps" },
            { to: "/guide", label: "Web guide" },
            { to: "/app-guide", label: "App guide" },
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
          &copy; {year} {BUSINESS_NAME}. Read freely, keep the record. {BUSINESS_ADDRESS}
        </p>
        <p>
          <span aria-hidden="true">🦊</span> Made for readers.
        </p>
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
        {links.map((l) => (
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
  if (here.length === 0) return null;
  return (
    <Container className="cap-stack py-3">
      {here.map((a) => (
        <Banner key={a.id} tone="info" title={a.title}>
          {a.body}
          {a.linkUrl ? (
            <>
              {" "}
              <a href={a.linkUrl} className="link">
                {a.linkLabel ?? "Read more"}
              </a>
            </>
          ) : null}
        </Banner>
      ))}
    </Container>
  );
}

export function PageShell({ children }: { children: React.ReactNode }) {
  const data = useRouteLoaderData<typeof RootLoader>("root");
  const username = data?.navUser?.username;
  const { pathname } = useLocation();
  return (
    <>
      <SiteNav />
      <main id="main" className="fx-main">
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
            current: (t.href === "/books" ? BOOKS_PATHS : [t.href]).some((p) =>
              isCurrent(pathname, p),
            ),
          }))}
        />
      ) : null}
    </>
  );
}
