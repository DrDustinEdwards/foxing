import { runBatch } from "@dustinedwards/site-runtime/d1";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { STORE_ORDER_ATTRIBUTE } from "@foxing/types";
import { sql } from "drizzle-orm";
import {
  PLUS_ENTITLEMENT,
  STORE_FEE_MOST,
  periodDays,
  recurs,
  storePaysAt,
  storeProductCents,
} from "../billing";
import type { Db } from "../db";
import { DAY_MS } from "../time";
import { boughtRepo, clubsRepo, ordersRepo, plusRepo, profilesRepo } from "../repositories";
import type { Order, Stmt } from "../repositories/orders";
import { requireOpenTo } from "./checkout";
import { DomainError } from "./errors";
import { isActiveMember } from "./membership";
import { each, moneyBackStmts } from "./settle";

// What is bought in the phone apps, reported by RevenueCat (https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields):
// Plus, a subscription the store renews, and everything else (a seat, dues, a gift, a donation, an online meeting's ticket), each
// one payment for an order the app asked for first.

export type RevenueCatEvent = {
  id: string;
  type: string;
  app_user_id?: string;
  environment?: string;
  store?: string;
  entitlement_ids?: string[] | null;
  original_transaction_id?: string;
  transaction_id?: string;
  product_id?: string;
  /** In US dollars; the two below are the parts of it the store kept, as RevenueCat estimates them. */
  price?: number | null;
  tax_percentage?: number | null;
  commission_percentage?: number | null;
  event_timestamp_ms: number;
  purchased_at_ms?: number | null;
  expiration_at_ms?: number | null;
  price_in_purchased_currency?: number | null;
  currency?: string | null;
  cancel_reason?: string;
  /** What the app told the store's library about the buyer: the order it was paying last. */
  subscriber_attributes?: Record<string, { value?: string | null }> | null;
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
    event.type === "TRANSFER"
      ? transferStmts(db, event)
      : storeProductCents(event.product_id) === null
        ? await orderStmts(db, event, now)
        : await saleStmts(db, event, now);
  if (!stmts) return "ignored";
  try {
    await runBatch(db, [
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
  // The event's own time, so one that arrives late cannot undo a newer one.
  const updatedAt = new Date(event.event_timestamp_ms);
  const annual = periodEnd !== null && periodEnd.getTime() - bought > 60 * DAY_MS;
  return [
    plusRepo.storeOrderStmt(db, {
      status,
      periodEnd,
      endsAtPeriodEnd: event.type === "CANCELLATION",
      updatedAt,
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
      sql`EXISTS (SELECT 1 FROM orders WHERE provider = ${provider} AND provider_ref = ${ref} AND updated_at = ${updatedAt.getTime()})`,
    ),
  ];
}

/** The store account's purchases now belong to another Foxing reader (they restored them there): the orders move, and both tiers follow. */
function transferStmts(db: Db, event: RevenueCatEvent) {
  const from = event.transferred_from ?? [];
  const to = event.transferred_to?.[0];
  const provider = STORES[event.store ?? ""];
  if (from.length === 0 || !to || !provider) return null;
  return [
    plusRepo.moveStoreOrdersStmt(db, from, to, provider),
    ...[...from, to].map((userId) => plusRepo.plusTierStatusStmt(db, userId)),
  ];
}

const unmatched = (provider: string, ref: string) => `store_unmatched:${provider}:${ref}`;

/**
 * Whether what a store order was for could no longer be had when its sale was made: its buyer said by their store to be under 18
 * or removed, its read or club gone, canceled or over, its meeting called off or begun or its buyer no longer a member, or the
 * buyer holding it already under another order.
 */
async function saleClosed(db: Db, order: Order, soldAt: Date): Promise<boolean> {
  const userId = order.userId ?? "";
  const club = order.clubId ? await clubsRepo.getClubById(db, order.clubId) : null;
  if (!club || club.cancelledAt) return true;
  if ((await profilesRepo.getProfileById(db, userId))?.storeUnder18At) return true;
  const seat = await clubsRepo.getMembership(db, club.id, userId);
  if (seat?.status === "banned") return true;
  if (order.kind === "ticket") {
    const meeting = order.meetingId ? await clubsRepo.getMeetingById(db, order.meetingId) : null;
    if (!meeting || meeting.cancelledAt || meeting.meetingDate <= soldAt) return true;
    if (!isActiveMember(seat?.status)) return true;
  }
  // Its price taken away since the checkout opened, a seat is no longer sold.
  if (order.kind === "seat" && !club.priceCents) return true;
  if (order.kind === "seat" || order.kind === "gift") {
    const open = await requireOpenTo(db, club, userId, soldAt).then(
      () => true,
      (err) => {
        // Anything but a refusal is a fault: the store's event is sent again.
        if (!(err instanceof DomainError)) throw err;
        return false;
      },
    );
    if (!open) return true;
  }
  return plusRepo.hasAlready(db, order);
}

/**
 * A sale that is not Plus. The app asked for its order first (checkout.ts), at the price of the product the store then sold, and
 * the sale pays the order the app named, or else the buyer's newest such order: what `paidStmts` writes for a card is written here. The payment is what the store
 * pays Foxing, its fee and tax already out, so the leader's share is of that, and it waits until the store has paid
 * (`payableAt`). A month or year bought this way ends on its date: the reader buys the next one, which starts where this one stops.
 * A refund is the store's to give, and it takes back what the sale bought.
 */
async function saleStmts(db: Db, event: RevenueCatEvent, now: Date): Promise<Stmt[] | null> {
  const provider = STORES[event.store ?? ""];
  const ref = event.transaction_id ?? event.original_transaction_id;
  const cents = storeProductCents(event.product_id);
  if (!provider || !ref || cents === null) return null;
  if (event.type === "CANCELLATION" && event.cancel_reason === "CUSTOMER_SUPPORT") {
    const order = await ordersRepo.getOrderByProviderRef(db, provider, ref);
    const [payment] = order ? await ordersRepo.listPayments(db, [order.id]) : [];
    // A sale no order asked for has nothing to take back. Any other refund heard of before its sale waits for it: RevenueCat
    // sends it again.
    if (await ordersRepo.eventSeen(db, unmatched(provider, ref))) return null;
    if (!order || !payment) throw new Error(`The refund of ${ref} came before its sale.`);
    const back = moneyBackStmts(db, order, payment, payment.amountCents, now);
    if (order.kind !== "seat") return back;
    // First, while the payment still says it was kept: the months bought after a refunded one start that much sooner.
    const period = periodDays(order.priceKind) * DAY_MS;
    return [plusRepo.storeTimeBackStmt(db, order, payment.id, period, now), ...back];
  }
  if (event.type !== "NON_RENEWING_PURCHASE" || !event.app_user_id) return null;
  if (await ordersRepo.getOrderByProviderRef(db, provider, ref)) return null;
  const found = await plusRepo.storeOrderToPay(
    db,
    event.app_user_id,
    provider,
    cents,
    event.subscriber_attributes?.[STORE_ORDER_ATTRIBUTE]?.value ?? null,
  );
  if (!found) {
    // Money a store took for nothing Foxing knows of: a person looks, and the buyer asks the store for it back.
    logEvent(
      "billing_store_sale_unmatched",
      { eventId: event.id, provider, ref },
      { level: "error" },
    );
    const known = await ordersRepo.eventSeen(db, unmatched(provider, ref));
    return known ? null : [ordersRepo.recordEvent(db, unmatched(provider, ref), event.type)];
  }
  const closed = await saleClosed(db, found, new Date(event.purchased_at_ms ?? now));
  const kept = (event.tax_percentage ?? 0) + (event.commission_percentage ?? STORE_FEE_MOST);
  const sale = [
    // One sale to an order: of two handled at once the second fails here, is sent again, and finds the next order.
    ordersRepo.recordEvent(db, `store_paid:${found.id}`, event.type),
    ordersRepo.insertPaymentStmt(db, closed ? { ...found, transfer: "none" } : found, {
      amountCents: Math.max(0, Math.round((event.price ?? cents / 100) * 100 * (1 - kept))),
      paidAt: now,
      payableAt: storePaysAt(now),
    }),
  ];
  // What can no longer be had buys nothing: the order stays closed with its payment, which no leader shares, and a person sees
  // that the buyer is owed it, since only the store can give it back.
  if (closed) {
    logEvent("billing_store_refund_owed", { orderId: found.id, ref }, { level: "error" });
    return [
      ...sale,
      ordersRepo.setOrderStmt(db, found.id, { status: "expired", providerRef: ref }, [
        "pending",
        "expired",
      ]),
    ];
  }
  // One the app gave up waiting for (a parent's approval can take days) is open again, in place of any other checkout the buyer
  // has since opened for the same thing. Its held seat may be gone, so a full read can gain one reader this way.
  const order = { ...found, status: "pending" };
  const seat = order.kind === "seat" && recurs(order.priceKind) && order.clubId;
  const until = seat ? await plusRepo.storeSeatEnd(db, seat, event.app_user_id) : null;
  const next = until && until > now;
  const seated =
    seat && isActiveMember((await clubsRepo.getMembership(db, seat, found.userId ?? ""))?.status);
  const from = seat ? (next ? until : now).getTime() : null;
  const ids = { providerRef: ref };
  return [
    ...sale,
    ...(order.kind === "seat" || order.kind === "ticket"
      ? [plusRepo.closeOtherCheckoutStmt(db, order)]
      : []),
    ordersRepo.setOrderStmt(
      db,
      order.id,
      {
        status: "pending",
        ...(from ? { periodEnd: new Date(from + periodDays(order.priceKind) * DAY_MS) } : {}),
        endsAtPeriodEnd: !!from,
      },
      ["pending", "expired"],
    ),
    // The next month of a seat already held gives nothing but its time: not again the club's reads its reader has since left.
    ...(next && seated
      ? ordersRepo.paidStmts(db, order, ids, now)
      : await boughtRepo.paidStmts(db, order, ids, now)),
  ];
}

/** The time a claimed gift, or a seat bought in a phone app, paid for has run out: its seat ends, unless its reader has since paid again. */
export async function endPaidTime(db: Db, now = new Date()): Promise<number> {
  const over = await plusRepo.listPaidTimeOver(db, now);
  await each(
    "paid_time_end",
    over,
    (order) => order.id,
    (order) =>
      runBatch(db, [
        ordersRepo.setOrderStmt(db, order.id, { status: ordersRepo.CANCELED }, ["paid"]),
        ...boughtRepo.endStmts(db, order),
      ]),
  );
  return over.length;
}
