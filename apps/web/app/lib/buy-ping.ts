import type { BuyLink } from "@foxing/types";

/** A shop link's `ping`: the browser posts here as the link is followed, on a page that runs no React too. */
export const buyPing = (retailer: string) =>
  retailer === "library" ? undefined : `/api/v1/buy-clicks/${retailer}`;

/** Said beside the shops' links, where some of them pay Foxing. */
export function commissionNote(links: BuyLink[]): string | null {
  const paying = links.flatMap((b) => (b.sponsored ? [b.label] : []));
  return paying.length ? `Foxing may earn a commission from ${paying.join(" and ")}.` : null;
}
