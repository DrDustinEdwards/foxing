import archivo from "capsomer/fonts/archivo-latin-wdth-normal.woff2?url";
import literata from "capsomer/fonts/literata-latin-wght-normal.woff2?url";
import type { Preload } from "@dustinedwards/site-runtime/preload";

/** The faces every page paints first; they are font-display: optional, so a face that misses its first ~100 ms stays in the fallback for that visit, and the preload gets it there in time. */
export const FONT_PRELOADS: Preload[] = [
  { href: archivo, as: "font", type: "font/woff2" },
  { href: literata, as: "font", type: "font/woff2" },
];
