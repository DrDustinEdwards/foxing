// Domain errors thrown by core write paths. They carry an HTTP status + stable code so the API error handler maps them to problem details
// (site-runtime ./http-errors); keeping authorization in core is what lets mobile reuse the rules.
export class DomainError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

/** What every payment route answers while Stripe is not set up. */
export const paymentsUnavailable = () =>
  new DomainError("unavailable", "Payments are not available right now.", 503);

export const domainErrors = {
  notFound: (message = "Not found.") => new DomainError("not_found", message, 404),
  forbidden: (message = "Not allowed.") => new DomainError("forbidden", message, 403),
  conflict: (message: string) => new DomainError("conflict", message, 409),
  validation: (message = "Invalid request.") => new DomainError("validation", message, 422),
  // The refusals a read's screens act on.
  seatRequired: (message = "Join this read first.") =>
    new DomainError("seat_required", message, 403),
  chapterClosed: () => new DomainError("chapter_closed", "This chapter is not open yet.", 403),
  readFull: () => new DomainError("read_full", "Every seat in this read is taken.", 409),
  adultRequired: () =>
    new DomainError("adult_required", "Confirm that you are 18 or older first.", 403),
  shareConsent: () =>
    new DomainError(
      "share_consent",
      "Agree first to the automated check that reads what you share. Reload the page or update the app to see it.",
      403,
    ),
  payoutsRequired: (message = "This read's leader cannot take payments yet.") =>
    new DomainError("payouts_required", message, 409),
  paymentRequired: (message: string) => new DomainError("payment_required", message, 409),
  quota: (message: string) => new DomainError("quota", message, 409),
};
