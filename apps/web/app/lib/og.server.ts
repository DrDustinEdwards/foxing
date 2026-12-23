// The share-card fonts and route answer the OG image routes share (site-runtime's shareCardResponse); each route builds its own card HTML.
import { googleFont, shareCardResponse } from "@dustinedwards/site-runtime/share-card";
import { drawShareCard } from "@dustinedwards/site-runtime/share-card-draw";
import { edgeCache } from "~/lib/cache.server";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { FONT_CACHE_ORIGIN, OG_CACHE_ORIGIN } from "~/lib/origins";

/** Raise it when a card's look changes, so none drawn before is served. */
const VERSION = 4;

/** The Foxing mark (the site's icon.svg) beside a label: the head of every card. Takumi draws inline SVG. */
function header(label: string): string {
  const mark =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="56" height="56"><rect width="64" height="64" rx="14" fill="#B04A1C"/>` +
    `<path fill="#FAF6EE" d="M18 13h29v9h-4l-1-3H30v10h10v7H30v12l5 1v3H17v-3l4-1V17l-3-1z"/></svg>`;
  return (
    `<div style="display:flex;align-items:center;">${mark}` +
    `<div style="display:flex;margin-left:18px;color:#B04A1C;font-size:26px;font-weight:500;letter-spacing:2px;">${label}</div></div>`
  );
}

/**
 * Every card's frame: the mark, the card's own words, a line at the foot, and a picture on the right if it has one. Written with no
 * whitespace between tags: satori counts a whitespace text node as a child and requires display:flex on any element with several.
 */
export const cardFrame = (
  body: string,
  { label = "FOXING", foot = "foxing.app", side = "" } = {},
): string =>
  `<div style="display:flex;width:100%;height:100%;background:#FAF6EE;font-family:'DM Sans';padding:72px;box-sizing:border-box;">` +
  `<div style="display:flex;flex-direction:column;justify-content:space-between;flex:1;${side && "padding-right:56px;"}">` +
  header(label) +
  `<div style="display:flex;flex-direction:column;">${body}</div>` +
  `<div style="display:flex;align-items:center;font-size:24px;color:#815E41;"><div style="display:flex;width:44px;height:4px;background:#D4622E;margin-right:16px;"></div>${foot}</div>` +
  `</div>${side}</div>`;

type OgCardFonts = { titleFamily: "Fraunces" | "DM Sans" };

async function loadOgFonts() {
  const options = { cache: edgeCache(), cacheOrigin: FONT_CACHE_ORIGIN };
  const [display, ui] = await Promise.all([
    googleFont("Fraunces", 600, options),
    googleFont("DM Sans", 500, options),
  ]);
  const fonts = [
    display ? { name: "Fraunces", data: display, weight: 600, style: "normal" } : null,
    ui ? { name: "DM Sans", data: ui, weight: 500, style: "normal" } : null,
  ].filter((font) => font !== null);
  if (fonts.length === 0) throw new Error("no share-card font loaded");
  return { fonts, titleFamily: display ? ("Fraunces" as const) : ("DM Sans" as const) };
}

/** The card at `path`, as `drawnFrom` has it, from the edge cache, else drawn from `build`'s HTML; a card that cannot be drawn is a 503 with Retry-After. */
export async function ogCard(
  path: string,
  drawnFrom: Record<string, string>,
  build: (fonts: OgCardFonts) => string | Promise<string>,
): Promise<Response> {
  let loaded: ReturnType<typeof loadOgFonts> | undefined;
  const fonts = () => {
    loaded ??= loadOgFonts();
    return loaded;
  };
  const card = await shareCardResponse(drawShareCard, {
    cacheKey: new Request(
      `${OG_CACHE_ORIGIN}/${path}?${new URLSearchParams({ ...drawnFrom, m: String(VERSION) })}`,
    ),
    cache: edgeCache(),
    fonts: async () => (await fonts()).fonts,
    html: async () => build(await fonts()),
  });
  if (card.status !== 200) return card;
  // A public page too: stored a week, purged with the pages; set after the card is kept under its own key, which needs the zone cache's s-maxage.
  const headers = new Headers(card.headers);
  for (const [name, value] of Object.entries(
    publicPageHeaders({ freshSeconds: 604800, staleSeconds: 0 }),
  ))
    headers.set(name, value);
  return new Response(card.body, { status: card.status, headers });
}
