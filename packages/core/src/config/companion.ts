// Per-user monthly quota gated on ESTIMATED COST, not request count: reading_order costs many times what word_lookup does, so a flat count either starves cheap
// actions or lets a user burn 30x the budget. The request-count backstop only stops a fast-action loop under the cost ceiling.
export const COMPANION_QUOTA = {
  // Under the $7.99 Plus price after Stripe's fees (Dustin, 2026-12-03): about 400 standard answers a month. Not advertised.
  ceilingCents: 300,
  requestBackstop: 3000,
  // 80% of the ceiling: from here a reply carries nearLimit, for the client's one-line notice.
  nearLimitCents: 240,
} as const;
