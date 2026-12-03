// Per-user monthly quota gated on ESTIMATED COST, not request count: deep_dive costs ~30x word_lookup, so a flat count either starves cheap
// actions or lets a user burn 30x the budget. The request-count backstop only stops a fast-action loop under the cost ceiling.
export const COMPANION_QUOTA = {
  // Under the $7.99 Plus price after Stripe's fees (Dustin, 2026-12-03): about 400 standard answers a month. Not advertised.
  monthlyCostCeilingCents: 300,
  monthlyRequestBackstop: 3000,
  // The share of the ceiling at which a reply carries nearLimit, for the client's one-line notice.
  nearLimitShare: 0.8,
} as const;
