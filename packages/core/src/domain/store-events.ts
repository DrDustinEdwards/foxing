import { PLUS_ENTITLEMENT } from "../billing";
import type { Db } from "../db";
import { ordersRepo, plusRepo, profilesRepo } from "../repositories";

// Plus bought in the phone app, reported by RevenueCat (https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields)

export type RevenueCatEvent = {
  id: string;
  type: string;
  app_user_id?: string;
  environment?: string;
  store?: string;
  entitlement_ids?: string[] | null;
  original_transaction_id?: string;
  event_timestamp_ms: number;
  purchased_at_ms?: number | null;
  expiration_at_ms?: number | null;
  price_in_purchased_currency?: number | null;
  currency?: string | null;
  cancel_reason?: string;
  transferred_from?: string[];
  transferred_to?: string[];
};

const STORES: Record<string, "apple" | "google"> = {
  APP_STORE: "apple",
  MAC_APP_STORE: "apple",
  PLAY_STORE: "google",
};

/** The events that say what a subscription is now. Every other type (a test, an experiment, a price notice) changes nothing here. */
const LIFECYCLE = new Set([
  "INITIAL_PURCHASE",
  "RENEWAL",
  "UNCANCELLATION",
  "SUBSCRIPTION_EXTENDED",
  "PRODUCT_CHANGE",
  "CANCELLATION",
  "BILLING_ISSUE",
  "EXPIRATION",
]);

/**
 * One RevenueCat event, whose app_user_id is the reader's Foxing id. Only a real purchase counts: a store's test purchase (SANDBOX)
 * gives nothing. Every purchase and renewal event carries when the paid time ends, so the order is set to what the event says; the
 * tier is then written by the same statement Stripe's events use. Plus ends when RevenueCat says it has (EXPIRATION, or a refund),
 * never by the date alone: the stores keep a subscription alive past its date while they retry a failed card.
 */
export async function handleRevenueCatEvent(
  db: Db,
  event: RevenueCatEvent,
  now = new Date(),
): Promise<"done" | "duplicate" | "ignored"> {
  if (event.environment !== "PRODUCTION") return "ignored";
  if (await ordersRepo.eventSeen(db, event.id)) return "duplicate";
  const stmts =
    event.type === "TRANSFER" ? transferStmts(db, event) : await orderStmts(db, event, now);
  if (!stmts) return "ignored";
  try {
    await ordersRepo.runBatch(db, [
      ordersRepo.recordEvent(db, event.id, `revenuecat.${event.type}`),
      ...stmts,
    ]);
  } catch (err) {
    if (await ordersRepo.eventSeen(db, event.id)) return "duplicate";
    throw err;
  }
  return "done";
}

async function orderStmts(db: Db, event: RevenueCatEvent, now: Date) {
  const provider = STORES[event.store ?? ""];
  const ref = event.original_transaction_id;
  if (!provider || !ref || !event.app_user_id || !LIFECYCLE.has(event.type)) return null;
  if (!event.entitlement_ids?.includes(PLUS_ENTITLEMENT)) return null;
  const profile = await profilesRepo.getProfileById(db, event.app_user_id);
  if (!profile) return null;
  const periodEnd = event.expiration_at_ms ? new Date(event.expiration_at_ms) : null;
  // A refund by the store takes the purchase back at once; any other cancellation runs to the end of the paid time.
  const refunded = event.type === "CANCELLATION" && event.cancel_reason === "CUSTOMER_SUPPORT";
  const ended = event.type === "EXPIRATION" || refunded;
  const status = ended ? ordersRepo.CANCELED : event.type === "BILLING_ISSUE" ? "past_due" : "paid";
  const bought = event.purchased_at_ms ?? now.getTime();
  const annual = periodEnd !== null && periodEnd.getTime() - bought > 60 * 24 * 60 * 60_000;
  return [
    plusRepo.storeOrderStmt(db, {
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
    plusRepo.plusTierStmt(
      db,
      profile.id,
      ended ? "canceled" : status === "paid" ? "active" : status,
      periodEnd,
    ),
  ];
}

/** The store account's purchases now belong to another Foxing reader (they restored them there): the orders move, and both tiers follow. */
function transferStmts(db: Db, event: RevenueCatEvent) {
  const from = event.transferred_from ?? [];
  const to = event.transferred_to?.[0];
  if (from.length === 0 || !to) return null;
  return [
    plusRepo.moveStoreOrdersStmt(db, from, to),
    ...[...from, to].map((userId) => plusRepo.plusTierStatusStmt(db, userId)),
  ];
}
