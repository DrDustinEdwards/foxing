// The client sends only the plan choice; the server maps it to a Stripe price id, never trusting a client-supplied price.
import { z } from "zod";

export const billingCheckoutInput = z.object({
  plan: z.enum(["monthly", "annual"]),
});

/** POST /billing/pay-due: the total the reader was shown. */
export const payDueInput = z.object({ amountCents: z.number().int().min(0) });

const ageBound = z.number().int().min(0).max(150).nullable();
/** POST /me/age-signal: the range the phone's app store declares. */
export const ageSignalInput = z.object({
  source: z.enum(["apple", "google"]),
  lowerBound: ageBound,
  upperBound: ageBound,
});

/** POST /reads/:id/checkout. */
export const seatCheckoutInput = z.object({
  ownCopy: z.boolean().optional(),
  shareEmail: z.boolean().optional(),
  code: z.string().max(64).optional(),
});
