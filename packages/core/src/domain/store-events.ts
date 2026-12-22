import type { Db } from "../db";
import { ordersRepo, profilesRepo } from "../repositories";

// Plus bought in the phone app, reported by RevenueCat (https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields)

export type RevenueCatEvent = {
  id: string;
  type: string;
  app_user_id: string;
  store?: string;
  original_transaction_id?: string;
  event_timestamp_ms: number;
  purchased_at_ms?: number | null;
  expiration_at_ms?: number | null;
  price_in_purchased_currency?: number | null;
  currency?: string | null;
};

const STORES: Record<string, "apple" | "google"> = {
  APP_STORE: "apple",
  MAC_APP_STORE: "apple",
  PLAY_STORE: "google",
};

/**
 * One RevenueCat event, whose app_user_id is the reader's Foxing id. Every purchase and renewal event carries when the paid time ends,
 * so the order is simply set to what the event says; the tier is then written by the same statement Stripe's events use.
 */
export async function handleRevenueCatEvent(
  db: Db,
  event: RevenueCatEvent,
  now = new Date(),
): Promise<"done" | "duplicate" | "ignored"> {
  const provider = STORES[event.store ?? ""];
  const ref = event.original_transaction_id;
  if (!provider || !ref) return "ignored";
  if (await ordersRepo.eventSeen(db, event.id)) return "duplicate";
  const profile = await profilesRepo.getProfileById(db, event.app_user_id);
  if (!profile) return "ignored";
  const periodEnd = event.expiration_at_ms ? new Date(event.expiration_at_ms) : null;
  const ended = event.type === "EXPIRATION" || (periodEnd !== null && periodEnd <= now);
  const status = ended ? ordersRepo.CANCELED : event.type === "BILLING_ISSUE" ? "past_due" : "paid";
  const bought = event.purchased_at_ms ?? now.getTime();
  const annual = periodEnd !== null && periodEnd.getTime() - bought > 60 * 24 * 60 * 60_000;
  try {
    await ordersRepo.runBatch(db, [
      ordersRepo.recordEvent(db, event.id, `revenuecat.${event.type}`),
      ordersRepo.storeOrderStmt(db, {
        status,
        periodEnd,
        endsAtPeriodEnd: event.type === "CANCELLATION",
        // The event's own time, so one that arrives late cannot undo a newer one.
        updatedAt: new Date(event.event_timestamp_ms),
        userId: profile.id,
        kind: "plus",
        priceKind: annual ? "annual" : "monthly",
        amountCents: Math.round((event.price_in_purchased_currency ?? 0) * 100),
        currency: (event.currency ?? "usd").toLowerCase(),
        transfer: "none",
        provider,
        providerRef: ref,
      }),
      ordersRepo.plusTierStmt(
        db,
        profile.id,
        ended ? "canceled" : status === "paid" ? "active" : status,
        periodEnd,
      ),
    ]);
  } catch (err) {
    if (await ordersRepo.eventSeen(db, event.id)) return "duplicate";
    throw err;
  }
  return "done";
}
