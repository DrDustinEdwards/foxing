/** A shop link's `ping`: the browser posts here as the link is followed, on a page that runs no React too. */
export const buyPing = (retailer: string) =>
  retailer === "library" ? undefined : `/api/v1/buy-clicks/${retailer}`;
