import { linkOpen } from "@foxing/client/not-open";
import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { BUSINESS_NAME } from "@dustinedwards/site-runtime/business";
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
import { Wordmark } from "./wordmark";

// The places of Foxing: Today, Library, Books, and Clubs in the header, with the reader's picture for Me, and all five in a
// phone's tab bar. Friends and the feed live under Me, paid reads beside the clubs, and picks, awards, and Book of the Month
// inside Books. A visitor's header also names the Journal and Pricing.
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
  { ...LIBRARY, icon: <Icon d={iconLibrary} />, paths: LIBRARY_PATHS },
  { href: "/books", label: "Books", icon: <Icon d={iconSearch} />, paths: BOOKS_PATHS },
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
    label: "Books",
    current: inAny(pathname, BOOKS_PATHS),
    groups: booksGroups(Boolean(user)),
    panelSize: "wide",
    panel: <BooksPanel signedIn={Boolean(user)} />,
  };
  const sections: HeaderSection[] = user
    ? [link(TODAY, [TODAY.href]), link(LIBRARY, LIBRARY_PATHS), discover, link(CLUBS, CLUB_PATHS)]
    : [
        discover,
        link(CLUBS, CLUB_PATHS),
        link({ id: "journal", href: "/journal", label: "Journal" }, ["/journal"]),
        link({ id: "pricing", href: "/pricing", label: "Pricing" }, ["/pricing"]),
      ];

  const extras: HeaderExtra[] = [
    {
      id: "search",
      label: PALETTE_LABEL,
      className: SEARCH_BUTTON_CLASS,
      icon: SEARCH_ICON,
      // The shortcut is named for a reader who has joined; a visitor sees a plain search field.
      keys: user ? "Ctrl K" : undefined,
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
          wordmark: <Wordmark live />,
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

/** Foxing's own accounts; each name is its mark's id in /social-marks.svg. */
const SOCIAL_LINKS = [
  { to: "https://x.com/foxingapp", label: "X" },
  { to: "https://bsky.app/profile/foxing.app", label: "Bluesky" },
];

const FOOTER_COLS: { title: string; links: [to: string, label: string][] }[] = [
  {
    title: "Books",
    links: [
      ["/books", "All books"],
      ["/awards", "Award winners"],
      ["/picks", "Book club picks"],
      ["/own-books", "Where to get books"],
      ["/journal", "The Journal"],
    ],
  },
  {
    title: "Foxing",
    links: [
      ["/features", "What Foxing does"],
      ["/pricing", "Pricing"],
      ["/clubs", CLUBS.label],
      ["/integrations", "Integrations"],
      ["/compare", "Compare reading apps"],
    ],
  },
  {
    title: "Help",
    links: [
      ["/guide", "How to use Foxing"],
      ["/support", "Support"],
      ["/about", "About"],
      ["/accessibility", "Accessibility"],
      ["/delete-account", "Delete your account"],
    ],
  },
];

function SiteFooter() {
  const [year] = useState(() => new Date().getUTCFullYear());
  return (
    <footer className="fx-footer">
      <Container className="fx-footer-cols">
        <div className="fx-footer-brand">
          <Wordmark label="Foxing" loading="lazy" decoding="async" />
          <p className="fx-footer-motto">Just finish the Foxing book.</p>
        </div>
        <nav aria-label="Follow" className="fx-footer-social">
          <p className="fx-footer-head">Follow</p>
          {SOCIAL_LINKS.map((l) => (
            <a key={l.to} href={l.to} rel="me" className="fx-footer-link">
              <svg role="img" aria-label={`Foxing on ${l.label}`}>
                <use href={`/social-marks.svg#${l.label}`} />
              </svg>
            </a>
          ))}
        </nav>
        {FOOTER_COLS.map((col) => (
          <nav key={col.title} aria-label={col.title}>
            <p className="fx-footer-head">{col.title}</p>
            <ul>
              {col.links
                .filter(([to]) => linkOpen(to))
                .map(([to, label]) => (
                  <li key={to}>
                    <Link to={to} className="fx-footer-link">
                      {label}
                    </Link>
                  </li>
                ))}
            </ul>
          </nav>
        ))}
      </Container>
      <Container className="fx-footer-base">
        <p>
          &copy; {year} {BUSINESS_NAME}
        </p>
        {/* A nav, like the lists above: outside one, a link takes the body text's tinted hover. */}
        <nav aria-label="Legal">
          <Link to="/privacy" className="fx-footer-link">
            Privacy
          </Link>
          <Link to="/terms" className="fx-footer-link">
            Terms
          </Link>
        </nav>
      </Container>
    </footer>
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
      <SiteFooter />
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
