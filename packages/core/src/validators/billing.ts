// The client sends only the plan choice; the server maps it to a Stripe price id, never trusting a client-supplied price.
import { z } from "zod";

export const billingCheckoutInput = z.object({
  plan: z.enum(["monthly", "annual"]),
});
export type BillingCheckoutInput = z.infer<typeof billingCheckoutInput>;

const ageBound = z.number().int().min(0).max(150).nullable();
/** POST /me/age-signal: the range the phone's app store declares. */
export const ageSignalInput = z.object({
  source: z.enum(["apple", "google"]),
  lowerBound: ageBound,
  upperBound: ageBound,
});

/** POST /reads/:id/checkout. A class's leader says how many seats, and names the school when it pays by invoice. */
export const seatCheckoutInput = z.object({
  ownCopy: z.boolean().optional(),
  shareEmail: z.boolean().optional(),
  code: z.string().max(64).optional(),
  seatCount: z.number().int().min(1).max(500).optional(),
  invoice: z
    .object({
      payerName: z.string().trim().min(1).max(200),
      payerEmail: z.string().email().max(320),
      payerZip: z.string().regex(/^\d{5}$/, "Enter the 5-digit ZIP code."),
      taxExempt: z.boolean().optional(),
    })
    .optional(),
});
