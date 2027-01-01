import bricolage from "capsomer/fonts/bricolage-grotesque-latin-wght-normal.woff2?url";
import type { Preload } from "@dustinedwards/site-runtime/preload";

/** The face every page paints first. It is font-display: optional, so if it misses its first ~100 ms it stays in the fallback for that visit, and the preload gets it there in time. Source Serif 4 is for book text and book titles, and loads where a page draws it. */
export const FONT_PRELOADS: Preload[] = [{ href: bricolage, as: "font", type: "font/woff2" }];
