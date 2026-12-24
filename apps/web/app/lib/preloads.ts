import archivo from "capsomer/fonts/archivo-latin-wdth-normal.woff2?url";
import type { Preload } from "@dustinedwards/site-runtime/preload";

/** The face every page paints first. It is font-display: optional, so if it misses its first ~100 ms it stays in the fallback for that visit, and the preload gets it there in time. Literata is for book text alone, and the reader loads it. */
export const FONT_PRELOADS: Preload[] = [{ href: archivo, as: "font", type: "font/woff2" }];
