// The React Router server build, for tests that run the real Worker entry (workers/app.ts): the
// real server entry and the real root (its Layout, loader and error boundary) around a stand-in for
// a cacheable public page, and five real routes: the reader, the terms, the club list, a club, and the journal post, which Carrel's
// preview draws. vitest.config.ts aliases
// virtual:react-router/server-build here, so what the security-headers test grades is what the
// real document shell renders, its inline scripts and nonces included.
import { createElement as h } from "react";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import {
  UNSAFE_withComponentProps,
  UNSAFE_withErrorBoundaryProps,
  type ServerBuild,
} from "react-router";
import * as entryServer from "../app/entry.server";
import * as rootModule from "../app/root";
import * as club from "../app/routes/club-detail";
import * as clubs from "../app/routes/clubs";
import * as journalPost from "../app/routes/journal-post";
import * as read from "../app/routes/read";
import * as terms from "../app/routes/terms";

const Page = () =>
  h("main", { id: "main" }, h("img", { src: "https://covers.foxing.app/x.jpg", alt: "" }));
const publicPage = {
  default: Page,
  headers: () => publicPageHeaders(),
};

function assetRoute(id: string, path: string | undefined, hasLoader: boolean, parentId?: string) {
  return {
    id,
    parentId,
    path,
    index: path === undefined ? true : undefined,
    module: `/stub-${id}.js`,
    imports: [],
    hasLoader,
    hasAction: false,
    hasClientLoader: false,
    hasClientAction: false,
    hasClientMiddleware: false,
    hasErrorBoundary: id === "root",
  };
}

const build = {
  entry: { module: entryServer },
  routes: {
    root: {
      id: "root",
      path: "",
      module: {
        ...rootModule,
        ErrorBoundary: UNSAFE_withErrorBoundaryProps(rootModule.ErrorBoundary),
      },
    },
    home: { id: "home", parentId: "root", index: true, module: publicPage },
    read: {
      id: "read",
      parentId: "root",
      path: "read/:slug",
      module: { ...read, default: UNSAFE_withComponentProps(read.default as never) },
    },
    journal: {
      id: "journal",
      parentId: "root",
      path: "journal/:slug",
      module: { ...journalPost, default: UNSAFE_withComponentProps(journalPost.default as never) },
    },
    terms: { id: "terms", parentId: "root", path: "terms", module: terms },
    clubs: {
      id: "clubs",
      parentId: "root",
      path: "clubs",
      module: { ...clubs, default: UNSAFE_withComponentProps(clubs.default as never) },
    },
    club: {
      id: "club",
      parentId: "root",
      path: "clubs/:slug",
      module: { ...club, default: UNSAFE_withComponentProps(club.default as never) },
    },
  },
  assets: {
    entry: { imports: [], module: "/stub-entry.js" },
    routes: {
      root: assetRoute("root", "", true),
      home: assetRoute("home", undefined, false, "root"),
      read: assetRoute("read", "read/:slug", true, "root"),
      journal: assetRoute("journal", "journal/:slug", true, "root"),
      terms: assetRoute("terms", "terms", false, "root"),
      clubs: assetRoute("clubs", "clubs", true, "root"),
      club: assetRoute("club", "clubs/:slug", true, "root"),
    },
    url: "/stub-manifest.js",
    version: "stub",
  },
  basename: "/",
  publicPath: "/",
  assetsBuildDirectory: "build/client",
  future: {},
  ssr: true,
  isSpaMode: false,
  prerender: [],
  routeDiscovery: { mode: "initial", manifestPath: "/__manifest" },
  unstable_getCriticalCss: undefined,
} as unknown as ServerBuild;

export default build;
export const {
  entry,
  routes,
  assets,
  basename,
  publicPath,
  assetsBuildDirectory,
  future,
  ssr,
  isSpaMode,
  prerender,
  routeDiscovery,
} = build;
