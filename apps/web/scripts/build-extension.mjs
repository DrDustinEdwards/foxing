// Builds the extension (extension/README.md) into extension/dist: `npm run build:extension -w web` makes the Chrome store's build,
// and `-- --firefox` makes Firefox's in extension/dist-firefox.
// `-- --site <origin>` points it at a local Foxing instead of foxing.app and adds DEV_KEY, and `-- --out <dir>` builds elsewhere.
// `-- --allow <pattern>`, as often as needed, allows those pages from the start, for the browser tests: a test can neither answer
// Chrome's question nor press the toolbar button.
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { build } from "vite";

const { values } = parseArgs({
  options: {
    firefox: { type: "boolean" },
    site: { type: "string" },
    out: { type: "string" },
    allow: { type: "string", multiple: true },
  },
});
const here = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const out = values.out ?? here(values.firefox ? "extension/dist-firefox" : "extension/dist");

/** The public half of a throwaway key, which gives an unpacked development build the same id every time. The store assigns the published id. */
const DEV_KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAuGaYFAkKSkuzD803BsJqNQkLtcz33Mo3vXbjTn95ZiAjOaPyOtCBE97dWuEZpPNs8FNk055XSQMpUxTwAjRHpLul5Jy0sVnq0BdazFoFi6zqg8zizq1c6A61PW0GotZhZDbTXNoqUe8Xt0PtcwDQ8pWz7D4ey4WvUHMtaazOZUkb8MzsqIOEdm2vCdje9m8dKs9KghWgIYZ2l/gLIfe1G5Cyra4d44L7S2/hFJinPYap+JDe9oiHETe490pk6VxRMsPfFW2T0ARYPsavIXV/uPIyPe4Xy17TR1Y6cPa1qQnn2Fhp0dZ+oyELnZc0e0vx1lJdXqXqQfAYhk4ezl/MAwIDAQAB";

const shared = {
  configFile: false,
  root: here("extension"),
  base: "./",
  publicDir: false,
  logLevel: "warn",
  resolve: { alias: { "~": here("app") } },
  define: values.site ? { "import.meta.env.VITE_FOXING_ORIGIN": JSON.stringify(values.site) } : {},
};

/** The site shows its fallback font when its own is late; here the fonts are on the computer, so the page waits the moment they take. */
const waitForFonts = {
  name: "wait-for-fonts",
  generateBundle(_, files) {
    for (const file of Object.values(files))
      if (file.fileName.endsWith(".css"))
        file.source = String(file.source).replaceAll(
          /font-display:\s*optional/g,
          "font-display:block",
        );
  },
};

await build({
  ...shared,
  plugins: [waitForFonts],
  build: {
    outDir: out,
    emptyOutDir: true,
    modulePreload: { polyfill: false },
    rolldownOptions: {
      input: {
        reader: here("extension/reader.html"),
        popup: here("extension/popup.html"),
        "service-worker": here("extension/service-worker.ts"),
      },
      output: { entryFileNames: "[name].js" },
    },
  },
});

// The script put into a store's page is one file with nothing to import: a page script cannot load a second file.
await build({
  ...shared,
  build: {
    outDir: out,
    emptyOutDir: false,
    lib: {
      entry: here("extension/page.ts"),
      formats: ["iife"],
      name: "foxingPage",
      fileName: () => "page.js",
    },
  },
});

const manifest = JSON.parse(readFileSync(here("extension/manifest.json"), "utf8"));
if (values.site) {
  if (!values.firefox) manifest.key = DEV_KEY;
  manifest.host_permissions = [`${values.site}/*`];
}
manifest.host_permissions.push(...(values.allow ?? []));
if (values.firefox) forFirefox(manifest);
writeFileSync(`${out}/manifest.json`, JSON.stringify(manifest, null, 2));
cpSync(here("extension/icons"), `${out}/icons`, { recursive: true });

/** Firefox runs the worker's script in a page of its own, and asks the reader about what leaves the computer as it installs. */
function forFirefox(manifest) {
  delete manifest.minimum_chrome_version;
  manifest.description = manifest.description.replace("in Chrome", "in Firefox");
  manifest.background = { scripts: ["service-worker.js"], type: "module" };
  manifest.action.default_area = "navbar";
  // Books and notes are kept on the computer, and Mozilla allows nothing from a private window to be stored.
  manifest.incognito = "not_allowed";
  manifest.browser_specific_settings = {
    gecko: {
      id: "extension@foxing.app",
      // The first, with 140 on desktop alone, to ask about data as it installs.
      strict_min_version: "142.0",
      // The books, quotes, and highlights a reader saves to Foxing, and the title of the page a quote came from.
      data_collection_permissions: { required: ["websiteContent", "browsingActivity"] },
    },
  };
}
