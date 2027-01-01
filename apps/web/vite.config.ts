import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import { nativeBuiltins } from "@dustinedwards/devkit/vite/native-builtins";
import { siteScript } from "@dustinedwards/devkit/vite/site-script";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  // The Worker bundle: Vite, not wrangler, builds it, so wrangler's "minify" does not apply here.
  // Source maps go up with the deploy (upload_source_maps) and are never served.
  environments: { ssr: { build: { minify: true, sourcemap: true } } },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Tiny modules many pages share: one chunk instead of nine, so each route lists one file in the Worker's manifest.
          groups: [
            {
              name: "shared",
              test: /(hooks\.react|theme-server|status\.react|sign-in-path|trusted-html|site-helpers\/text|render\/format)\.m?js$/,
            },
          ],
        },
      },
    },
  },
  // react-dom/server's workerd entry (server.edge.js) also requires the legacy renderToString build, which nothing here
  // calls; the build points at the edge file that holds renderToReadableStream, the only renderer used (entry.server.tsx).
  // Dev keeps the package entry. A react-dom that moves the file fails the build rather than the Worker.
  resolve: {
    tsconfigPaths: true,
    ...(command === "build" && {
      alias: {
        "react-dom/server": fileURLToPath(
          new URL(
            "cjs/react-dom-server.edge.production.js",
            import.meta.resolve("react-dom/package.json"),
          ),
        ),
      },
    }),
  },
  // Order matters: nativeBuiltins first (it swaps a polyfill for the platform function before anything resolves it),
  // then cloudflare (runs server code in workerd), then reactRouter.
  // siteScript builds /site.js and the islands it starts (app/site.ts, app/islands/*.ts): the only script a public page
  // runs. A page that hydrates (`handle = { hydrate: true }`, or a signed-in reader; root.tsx) gets React instead.
  plugins: [
    nativeBuiltins(),
    // Local state stays where wrangler's `--local` D1 commands (the seed and the browser specs) keep theirs.
    cloudflare({ viteEnvironment: { name: "ssr" }, persistState: { path: ".wrangler/state" } }),
    reactRouter(),
    siteScript({ toolbar: false }),
  ],
}));
