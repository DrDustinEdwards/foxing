// The share-card frame, font, and route answer the OG image routes share (site-runtime's shareCardResponse); each route builds its own card HTML.
import bricolage from "capsomer/fonts/bricolage-grotesque-latin-wght-normal.woff2?inline";
import { fromBase64 } from "@dustinedwards/site-runtime/encoding";
import { shareCardResponse } from "@dustinedwards/site-runtime/share-card";
import { drawShareCard } from "@dustinedwards/site-runtime/share-card-draw";
import { edgeCache } from "~/lib/cache.server";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { FOX, FOX_MARK, GROUND } from "~/lib/brand";
import { OG_CACHE_ORIGIN } from "~/lib/origins";

/** Raise it when a card's look changes, so none drawn before is served. */
const VERSION = 9;

/** The site's light colors (Capsomer's Foxing layer): the card renderer reads no CSS variables. */
const INK = "#1b1b1d";
export const CARD_MUTED = "#4a4a4f";

/** A headline in the site's face: ExtraBold, sentence case, set tight. */
export const headline = (text: string, size: number): string =>
  `<div style="display:flex;font-size:${size}px;font-weight:800;letter-spacing:-0.028em;color:${INK};line-height:1.04;">${text}</div>`;

/** The Foxing mark (the site's icon.svg) beside a label: the head of every card. Takumi draws inline SVG. */
function header(label: string): string {
  const mark =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="56" height="56"><rect width="64" height="64" rx="14" fill="${FOX}"/>` +
    `<path fill="#fff" fill-rule="evenodd" d="${FOX_MARK}"/></svg>`;
  return (
    `<div style="display:flex;align-items:center;">${mark}` +
    `<div style="display:flex;margin-left:18px;color:${INK};font-size:30px;font-weight:800;">${label}</div></div>`
  );
}

/**
 * Every card's frame: the mark, the card's own words, a line at the foot, and a picture on the right if it has one. Written with no
 * whitespace between tags: a whitespace text node counts as a child of the flex box.
 */
export const cardFrame = (
  body: string,
  { label = "Foxing", foot = "foxing.app", side = "" } = {},
): string =>
  `<div style="display:flex;width:100%;height:100%;background:${GROUND};font-family:'Bricolage Grotesque';padding:72px;box-sizing:border-box;">` +
  `<div style="display:flex;flex-direction:column;justify-content:space-between;flex:1;${side && "padding-right:56px;"}">` +
  header(label) +
  `<div style="display:flex;flex-direction:column;">${body}</div>` +
  `<div style="display:flex;font-size:26px;font-weight:600;color:${FOX};">${foot}</div>` +
  `</div>${side}</div>`;

/** Bricolage Grotesque with its weight axis, so one file draws both the headlines and the words under them. */
const FONTS = [
  { name: "Bricolage Grotesque", data: fromBase64(bricolage.slice(bricolage.indexOf(",") + 1)) },
];

/** The card at `path`, as `drawnFrom` has it, from the edge cache, else drawn from `build`'s HTML; a card that cannot be drawn is a 503 with Retry-After. */
export async function ogCard(
  path: string,
  drawnFrom: Record<string, string>,
  build: () => string | Promise<string>,
): Promise<Response> {
  const card = await shareCardResponse(drawShareCard, {
    cacheKey: new Request(
      `${OG_CACHE_ORIGIN}/${path}?${new URLSearchParams({ ...drawnFrom, m: String(VERSION) })}`,
    ),
    cache: edgeCache(),
    fonts: FONTS,
    html: async () => build(),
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
