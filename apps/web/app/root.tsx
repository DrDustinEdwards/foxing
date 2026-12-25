// First, before any module that builds a Zod schema: React Router evaluates the route modules ahead of entry.client's
// startPage(), and Zod's caught new Function("") probe is a Trusted Types violation under the enforced policy.
import "@dustinedwards/site-runtime/zod-jitless";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { iconLinks } from "@drdustinedwards/site-helpers/icons";
import { createApiClient, createFoxingQueryClient, FoxingDataProvider } from "@foxing/client";
import { createDb, views } from "@foxing/core";
import { ErrorPage, errorTitle } from "capsomer/react/error-page";
import { LinkPrefetch } from "capsomer/react/link";
import type { Asking } from "./components/share-consent";
import { MARKS_SEEN } from "./lib/prefetch";
import { themeColorTags, themeScript } from "capsomer/theme-server";
import { THEME_PREF_KEY } from "./lib/theme";
import { Suspense, lazy, useState } from "react";
import { SITE_SCRIPT } from "virtual:islands";
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useMatches,
  useRouteLoaderData,
} from "react-router";
import type { Route } from "./+types/root";
import stylesheet from "./app.css?url";
import { cloudflareContext } from "./context";
import { getNavUser } from "./lib/nav.server";
import { readerOf } from "./lib/profile.server";
import { cloudflareBeaconPinned } from "@dustinedwards/site-runtime/csp";
import { useNonce } from "@dustinedwards/site-runtime/nonce";
import { WEB_ANALYTICS_TOKEN } from "./lib/origins";
import { SITE_NAME } from "./lib/seo";
import { markup } from "capsomer/behavior/trusted-html";

// navUser is null for anonymous requests, keeping the server-rendered HTML signed-out (and edge-cacheable).
export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const [navUser, reader, announcements] = await Promise.all([
    getNavUser(env, request),
    readerOf(env, request),
    // An extra on every page: one that cannot be read leaves the page standing.
    views.announcements(createDb(env.DB)).catch((error: unknown) => {
      logEvent("announcements_failed", { error }, { level: "error" });
      return [];
    }),
  ]);
  return { navUser, anonymous: !reader, announcements };
}

export function meta({ error }: Route.MetaArgs) {
  return error ? [{ title: errorTitle(error, SITE_NAME) }] : [];
}

export const links: Route.LinksFunction = () => [
  { rel: "stylesheet", href: stylesheet },
  ...iconLinks(),
];

// Set data-theme before paint so there is no theme flash: the stored preference wins, otherwise the OS. With no stored
// preference the page goes on following the OS when it changes, except in the reader, whose page has its own theme.
const FOLLOW_OS = `try{var m=matchMedia("(prefers-color-scheme: dark)"),d=document.documentElement,f=function(){d.setAttribute("data-theme",m.matches?"dark":"light")};f();m.addEventListener("change",function(){try{var t=localStorage.getItem(${JSON.stringify(THEME_PREF_KEY)});if(t!=="light"&&t!=="dark"&&!d.dataset.canvas)f()}catch(e){}})}catch(e){}`;
const NO_FLASH = `${FOLLOW_OS}${themeScript(THEME_PREF_KEY)}`;

export function Layout({ children }: { children: React.ReactNode }) {
  const nonce = useNonce();
  // HYDRATION IS OPT-IN BY ROUTE (`handle = { hydrate: true }`): public pages send no React (header, theme button and search
  // run from /site.js and app/islands/); the signed-in app, reader, admin, sign-in and search opt in, and a signed-in reader
  // hydrates every page (the account panel is React's; their pages are never edge-cached).
  const root = useRouteLoaderData<typeof loader>("root");
  const signedIn = Boolean(root?.navUser);
  const matches = useMatches();
  const hydrates =
    signedIn ||
    matches.some((m) => (m.handle as { hydrate?: boolean } | undefined)?.hydrate === true);
  // A page whose theme can differ from the site's (the reader) settles it here too, before paint.
  const pageTheme = matches
    .map((m) => (m.handle as { themeScript?: string } | undefined)?.themeScript ?? "")
    .join("");
  // The Web Analytics beacon follows client navigations itself (`spa: 2`), so a signed-in reader's document never carries it
  // (nor that of one still onboarding): from a public first page it would report every private address they went on to. Signed out, a private page (`handle =
  // { privatePage: true }`, beside each PRIVATE_PAGE_HEADERS) leaves it off too. Decided once, by the document the server
  // sent (signing in or out loads a new one): a script React adds later never runs, and one it takes away already has.
  const [counted] = useState(
    () =>
      root?.anonymous === true &&
      !matches.some(
        (m) => (m.handle as { privatePage?: boolean } | undefined)?.privatePage === true,
      ),
  );
  return (
    <html
      lang="en"
      data-theme="light"
      data-family="fox"
      data-cap-site="foxing"
      data-density="comfortable"
    >
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="text-scale" content="scale" />
        {/* The theme button repaints both once a reader chooses (capsomer theme-switch). */}
        {themeColorTags(null, { light: "#e8e8e6", dark: "#131314" }).map((tag) => (
          <meta key={tag.media} {...tag} />
        ))}
        {/* Raw HTML: static no-flash theme script. */}
        <script nonce={nonce} dangerouslySetInnerHTML={markup(NO_FLASH + pageTheme)} />
        <Meta />
        <Links nonce={nonce} />
        {/* Same-origin, so script-src 'self' allows it; the nonce is renewed per reader like every other. Not on a
            hydrating page, whose React components wire the same markup themselves. */}
        {hydrates ? null : <script {...SITE_SCRIPT} defer nonce={nonce} />}
        {/* Every page leaves with no-transform (workers/app.ts), so Cloudflare adds no beacon and the page writes it. */}
        {counted ? (
          <script
            {...cloudflareBeaconPinned(WEB_ANALYTICS_TOKEN)}
            nonce={nonce}
            suppressHydrationWarning
          />
        ) : null}
      </head>
      <body>
        {children}
        {hydrates ? (
          <>
            <ScrollRestoration nonce={nonce} />
            <Scripts nonce={nonce} />
          </>
        ) : null}
      </body>
    </html>
  );
}

const ShareConsent = lazy(() => import("./components/share-consent"));

export default function App() {
  const [asking, setAsking] = useState<Asking | null>(null);
  const [api] = useState(() =>
    createApiClient({
      askToShare: (privately) =>
        new Promise((resolve) => {
          const answer = (agreed: boolean) => {
            setAsking(null);
            resolve(agreed);
          };
          setAsking({ privately, answer });
        }),
    }),
  );
  // One QueryClient per document, so the server never shares a cache between requests.
  const [queryClient] = useState(createFoxingQueryClient);
  return (
    <LinkPrefetch exclude={MARKS_SEEN}>
      <FoxingDataProvider api={api} queryClient={queryClient}>
        <Outlet />
        {asking ? (
          <Suspense>
            <ShareConsent {...asking} />
          </Suspense>
        ) : null}
      </FoxingDataProvider>
    </LinkPrefetch>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ErrorPage error={error} home="/" dev={import.meta.env.DEV} />;
}
