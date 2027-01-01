// Opening a checkout: the order is claimed here and its Stripe session opened. What is bought is the caller's (orders.ts for a seat
// or Plus, club-money.ts for a ticket, a shared cost, a gift or a donation).
import { isUniqueViolation } from "@dustinedwards/site-runtime/d1";
import { logEvent } from "@dustinedwards/site-runtime/log";
import type * as W from "@foxing/types";
import {
  type BillingClient,
  CHECKOUT_MS,
  type Store,
  StripeError,
  refundTerms,
  storePriceCents,
  storeProduct,
} from "../billing";
import type { Db } from "../db";
import { ordersRepo, paymentsRepo, profilesRepo } from "../repositories";
import type { Club } from "../repositories/clubs";
import type { Order } from "../repositories/orders";
import { chapterSpans } from "../repositories/reads";
import { blockedWithLeaders } from "../repositories/safety";
import { isClubMember } from "./book-clubs";
import { domainErrors } from "./errors";
import type { Money } from "./orders";
import { readState } from "./reads";

export const checkoutOpen = () =>
  domainErrors.conflict("A checkout is already open. Finish it, or try again in half an hour.");

const outOfDate = () => domainErrors.conflict("That checkout was out of date. Try again.");

/** Whether a read or club takes money at all. One currency for now: the card fee Stripe reports and a leader's debt are both counted in Foxing's own. */
export const sells = (club: Club) =>
  // A club or read with no price of its own has no currency, and charges in Foxing's own.
  !!club.publishedAt && !club.cancelledAt && (club.currency ?? "usd") === "usd";

/**
 * Whether this buyer may pay this read's or club's leader, and where the money goes: "house" when the leader is one of Foxing's
 * administrators, whose money stays with Foxing and needs no leader account.
 */
export async function sellsFor(
  db: Db,
  club: Club,
  buyerId: string,
  isAdmin: (email: string) => boolean,
): Promise<"house" | "leader"> {
  const profile = await profilesRepo.getProfileById(db, buyerId);
  if (!profile?.adultConfirmedAt) throw domainErrors.adultRequired();
  const pays = await paymentsRepo.paysTo(db, club.creatorId, isAdmin);
  if (!pays) throw domainErrors.payoutsRequired();
  return pays;
}

/**
 * What joining for free refuses, a paid or given seat refuses too: a block between this person and a leader, a club's read for
 * someone outside the club, and a read that has finished, by its leader or by its dates.
 */
export async function requireOpenTo(db: Db, club: Club, userId: string, now: Date): Promise<void> {
  if (club.creatorId !== userId && (await blockedWithLeaders(db, [userId], club.id)).size > 0)
    throw domainErrors.notFound("Read not found.");
  if (club.clubId && club.creatorId !== userId && !(await isClubMember(db, club, userId)))
    throw domainErrors.forbidden("Join its book club to read with it.");
  const span = (await chapterSpans(db, [club.id])).get(club.id);
  if (club.cancelledAt) throw domainErrors.conflict("This read was canceled.");
  if (!club.selfPaced && readState(club, span, now.getTime()) === "finished")
    throw domainErrors.conflict("This read has finished.");
}

/** What a seat is called on Stripe's page and receipt. */
export const seatName = (club: Club) =>
  club.isWriter ? `Membership: ${club.name}` : `Seat in ${club.name}`;

/** Whose seat a row of `clubs` sells. */
const seatOf = (club: Club) =>
  club.isWriter ? "writer" : club.currentBookId || club.clubId ? "read" : "club";

/** The refund rule as the buyer of this order is told it at Stripe's checkout. */
export const refundsOf = (club: Club, order: Pick<Order, "kind" | "priceKind">) =>
  refundTerms({ ...order, of: seatOf(club), selfPaced: club.selfPaced });

/** The page a checkout comes back to: the read's, the book club's, or the writer's own. */
export async function clubPage(db: Db, origin: string, club: Club): Promise<string> {
  if (club.isWriter)
    return `${origin}/writers/${(await profilesRepo.getProfileById(db, club.creatorId))?.username}`;
  return `${origin}/${seatOf(club)}s/${club.slug ?? club.id}`;
}

export type OpenedCheckout = W.CheckoutResult | W.StoreCheckoutResult;

/** Who is paying, and the store whose billing they pay by when they are in a phone app. */
export type Buyer = { userId: string; email: string; store?: Store };

/**
 * What the buyer pays for something priced for the website: more in a phone app, where the store keeps its part. `card` is what the
 * stores do not sell, a thing used outside the app, and it is refused there.
 */
export function priceFor(buyer: Buyer, webCents: number, card = false): number {
  if (!buyer.store) return webCents;
  const cents = card ? null : storePriceCents(webCents);
  if (cents === null) throw domainErrors.conflict("This one is paid for on the website.");
  return cents;
}

/**
 * The buyer's Stripe customer, made before their first checkout: two first checkouts, each left to make its own, would leave their
 * cards and subscriptions on two. The key is the same for two at once, and another once the customer has been unlinked. Null when
 * Stripe would not make one, and the checkout then makes it.
 */
async function customerOf(m: Money, buyer: Buyer): Promise<string | null> {
  const profile = await profilesRepo.getProfileById(m.db, buyer.userId);
  if (!profile || profile.stripeCustomerId) return profile?.stripeCustomerId ?? null;
  try {
    const made = await m.client.createCustomer({
      userId: buyer.userId,
      email: buyer.email,
      idempotencyKey: `customer:${buyer.userId}:${profile.updatedAt.getTime()}`,
    });
    await profilesRepo.linkStripeCustomerStmt(m.db, buyer.userId, made);
  } catch (err) {
    // The other checkout is having it made at this moment.
    if (err instanceof StripeError && err.httpStatus === 409)
      throw domainErrors.conflict("Another checkout is starting. Try again.");
    logEvent("billing_customer_failed", { error: String(err) }, { level: "error" });
  }
  return (await profilesRepo.getProfileById(m.db, buyer.userId))?.stripeCustomerId ?? null;
}

/**
 * Opens the order's Stripe checkout. The order id is the idempotency key, so a second click, a second tab or a retried request gets
 * the same session back and never a second one. Only Stripe's plain no frees the claim: after a timeout or a fault at Stripe the
 * session may exist and be paid, so the order stays open for it.
 */
export async function openCheckout(
  m: Money,
  order: Order,
  buyer: Buyer,
  session: Pick<
    Parameters<BillingClient["createCheckoutSession"]>[0],
    "line" | "successUrl" | "cancelUrl" | "refunds"
  >,
): Promise<OpenedCheckout> {
  // Bought in a phone app: the store takes the payment, and its report of it finds this order (store-events.ts).
  // Asked for again, it is marked as the buyer's latest, which is the one their next sale at this price pays.
  if (order.provider !== "stripe") {
    await ordersRepo.setOrder(m.db, order.id, {}, "pending");
    return { orderId: order.id, productId: storeProduct(order.amountCents) };
  }
  const existingCustomerId = await customerOf(m, buyer);
  try {
    const opened = await m.client.createCheckoutSession({
      ...session,
      orderId: order.id,
      customerEmail: buyer.email,
      clientReferenceId: buyer.userId,
      existingCustomerId,
      idempotencyKey: `checkout:${order.id}`,
      expiresAt: Math.floor((order.createdAt.getTime() + CHECKOUT_MS) / 1000),
    });
    await ordersRepo.setOrder(m.db, order.id, { stripeCheckoutId: opened.id }, "pending");
    return { url: opened.url, orderId: order.id };
  } catch (err) {
    // Stripe answers 409 while the first request with this key is still running.
    if (err instanceof StripeError && err.httpStatus === 409) throw checkoutOpen();
    // The order was opened before something about its checkout changed (the sales tax switch), so its key is spent on the old page.
    // That page is closed before the order is, or both it and the next one could be paid.
    if (
      err instanceof StripeError &&
      err.stripeType === "idempotency_error" &&
      order.stripeCheckoutId
    ) {
      await m.client.expireCheckoutSession(order.stripeCheckoutId);
      await ordersRepo.setOrder(m.db, order.id, { status: "expired" }, "pending");
      throw outOfDate();
    }
    if (err instanceof StripeError && err.refused) {
      await ordersRepo.setOrder(m.db, order.id, { status: "expired" }, "pending");
      // Stripe was never reached when the order was made, and by now its half hour is too short to open.
      if (err.param === "expires_at") throw outOfDate();
    }
    throw err;
  }
}

/** Whether an order's checkout may still be open and paid. */
export const payable = (order: Order, now: Date) =>
  order.status === "pending" && order.createdAt.getTime() + CHECKOUT_MS > now.getTime();

/**
 * A new pending order, or the one already open for the same thing: a book's is claimed, and a gift or donation of the same amount
 * is found again. A meeting's second tab is refused by the unique index on its pending orders.
 */
export async function newOrder(db: Db, values: NewOrder, now: Date): Promise<Order> {
  if (values.bookId) return claimOrder(db, values, now);
  if (!values.meetingId) {
    const open = await ordersRepo.getPendingOrder(db, values.userId, values);
    if (open && payable(open, now) && same(open, values)) return open;
  }
  return ordersRepo.insertOrder(db, values).catch((err) => {
    throw isUniqueViolation(err) ? checkoutOpen() : err;
  });
}

type NewOrder = Parameters<typeof ordersRepo.insertOrder>[1] & { userId: string };

const same = (o: Order, values: NewOrder) =>
  o.priceKind === values.priceKind &&
  o.provider === (values.provider ?? "stripe") &&
  o.amountCents === values.amountCents;

/** The buyer's pending order for this thing, made now or found: the unique index on pending orders is the claim. */
export async function claimOrder(db: Db, values: NewOrder, now: Date): Promise<Order> {
  const open = await ordersRepo.getPendingOrder(db, values.userId, values);
  if (open) {
    // A different choice while the first session can still be paid would let both be paid.
    if (payable(open, now)) {
      if (same(open, values)) return open;
      throw checkoutOpen();
    }
    await ordersRepo.setOrder(db, open.id, { status: "expired" }, "pending");
  }
  try {
    return await ordersRepo.insertOrder(db, { ...values, createdAt: now, updatedAt: now });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // Lost a race with the buyer's other tab, which holds the claim now.
    const theirs = await ordersRepo.getPendingOrder(db, values.userId, values);
    if (theirs && same(theirs, values)) return theirs;
    throw checkoutOpen();
  }
}
