// Buying: a seat in a read, or Plus. An order is opened here and paid by Stripe's event (order-events.ts);
// a refund is asked of Stripe here and written down by the same code its event runs, so the two can never disagree.
import { runBatch } from "@dustinedwards/site-runtime/d1";
import type * as W from "@foxing/types";
import { logEvent } from "@dustinedwards/site-runtime/log";
import {
  type BillingClient,
  type BillingPlan,
  type BillingPriceConfig,
  PLUS_PRICING,
  SEAT_HOLD_MS,
  StripeError,
  priceIdForPlan,
  recurs,
  beforeTax,
  refundTerms,
  taxCode,
  tierForStatus,
} from "../billing";
import type { Db } from "../db";
import {
  boughtRepo,
  clubsRepo,
  leftLeadersRepo,
  ordersRepo,
  plusRepo,
  profilesRepo,
} from "../repositories";
import { askStoreNotice } from "../repositories/money-notices";
import type { Order } from "../repositories/orders";
import { requireClub } from "./club-guards";
import { domainErrors, paymentsUnavailable } from "./errors";
import { owesAsks, requireRoom } from "./seats";
import {
  type Buyer,
  type OpenedCheckout,
  claimOrder,
  priceFor,
  openCheckout,
  clubPage,
  seatName,
  refundsOf,
  requireOpenTo,
  sells,
  sellsFor,
} from "./checkout";
import { orderViews } from "./order-views";
import { applyRefund, each, refundAtStripe } from "./settle";
import { type RefundAsk, refundable } from "./refund-rule";

export type Money = { db: Db; client: BillingClient };
export type { Buyer };

export { orderViews };

export async function listOrders(db: Db, userId: string): Promise<W.Order[]> {
  return orderViews(db, await ordersRepo.listOrdersForUser(db, userId), "buyer");
}

/** The buyer's own order; the checkout return page polls it until Stripe's event has arrived. */
export async function getOrder(db: Db, userId: string, orderId: string): Promise<W.Order> {
  const order = await ordersRepo.getOrder(db, orderId);
  if (!order || order.userId !== userId) throw domainErrors.notFound("Order not found.");
  return (await orderViews(db, [order], "buyer"))[0];
}

// Checkout

export async function startPlusCheckout(
  m: Money,
  buyer: Buyer,
  plan: BillingPlan,
  prices: BillingPriceConfig,
  origin: string,
): Promise<OpenedCheckout> {
  const profile = await profilesRepo.getProfileById(m.db, buyer.userId);
  // A second checkout would start a second subscription on the same customer. The tier is the test: it is on exactly while a
  // Plus order of theirs is live.
  if (profile?.subscriptionTier === "plus")
    throw domainErrors.conflict(
      "You already have a subscription. Manage it from the billing portal.",
    );
  const order = await claimOrder(
    m.db,
    {
      userId: buyer.userId,
      kind: "plus",
      priceKind: plan,
      amountCents: plan === "annual" ? PLUS_PRICING.annualCents : PLUS_PRICING.monthlyCents,
      currency: "usd",
      transfer: "none",
    },
    new Date(),
  );
  return openCheckout(m, order, buyer, {
    line: { priceId: priceIdForPlan(plan, prices), amountCents: order.amountCents },
    successUrl: `${origin}/settings?billing=success`,
    cancelUrl: `${origin}/settings?billing=canceled`,
    refunds: refundTerms(order),
  });
}

export type SeatCheckout = {
  ownCopy?: boolean;
  shareEmail?: boolean;
  code?: string;
};

/**
 * Starts paying for a seat. `isAdmin` says whether an email is one of Foxing's administrators: a read led by one is a house read,
 * whose money stays with Foxing, so it needs no leader account and its orders make no transfer.
 */
export async function startSeatCheckout(
  m: Money,
  buyer: Buyer,
  clubId: string,
  input: SeatCheckout,
  ctx: { origin: string; isAdmin: (email: string) => boolean; now?: Date },
): Promise<OpenedCheckout> {
  const now = ctx.now ?? new Date();
  const club = await requireClub(m.db, clubId);
  const seat = await clubsRepo.getMembership(m.db, clubId, buyer.userId);
  const leads = club.creatorId === buyer.userId;
  // A link-only read is found by its code or by an invitation, never by its id; a writer's closed page takes nobody new.
  const known = club.isWriter ? seat?.status === "invited" : !!seat;
  if (club.visibility === "private" && !leads && !known && input.code !== club.joinCode)
    throw domainErrors.notFound("Read not found.");
  if (!sells(club) || !club.priceCents || !club.priceKind)
    throw domainErrors.conflict("This read is not selling seats.");
  await requireOpenTo(m.db, club, buyer.userId, now);
  const house = (await sellsFor(m.db, club, buyer.userId, ctx.isAdmin)) === "house";

  const order = {
    kind: "seat",
    clubId,
    priceKind: club.priceKind,
    amountCents: priceFor(buyer, club.priceCents),
    provider: buyer.store ?? "stripe",
    currency: "usd",
    transfer: house ? "none" : "leader",
  };
  const page = await clubPage(m.db, ctx.origin, club);

  // A month or year bought in a phone app does not renew by itself: its reader buys the next one, which starts when this one ends.
  const again =
    !!buyer.store &&
    seat?.status === "active" &&
    (await plusRepo.storeSeatEnd(m.db, clubId, buyer.userId)) !== null;
  if (leads || (seat?.status === "active" && !again) || seat?.status === "past_due")
    throw domainErrors.conflict("You already have a seat in this read.");
  if (seat?.status === "banned") throw domainErrors.forbidden("You were removed from this read.");
  const approved = seat?.status === "pending_payment" || seat?.status === "invited";
  if (
    seat?.status === "requested" ||
    seat?.status === "waitlisted" ||
    (club.memberApproval && !approved && !again)
  )
    throw domainErrors.paymentRequired("The leader has to approve you before you pay.");
  // Joining takes the rules and the answers; paying does not go around it. A month or year bought again owes nothing new.
  if (!again && owesAsks(club, seat))
    throw domainErrors.validation("Join first: agree to the rules and answer the questions.");
  if (!again) await requireRoom(m.db, club, seat, now);
  // Refused before the order and the seat are held: with no Stripe to open a page, the hold would keep a place for half an hour.
  if (order.provider === "stripe" && m.client.notConfigured) throw paymentsUnavailable();
  const claimed = await claimOrder(m.db, { ...order, userId: buyer.userId }, now);
  if (!again) {
    const held = await ordersRepo.holdSeat(m.db, {
      clubId,
      userId: buyer.userId,
      payBy: new Date(claimed.createdAt.getTime() + SEAT_HOLD_MS),
      ownCopy: input.ownCopy ?? false,
      shareEmail: input.shareEmail ?? false,
    });
    if (!held) {
      await ordersRepo.setOrder(m.db, claimed.id, { status: "expired" }, "pending");
      throw domainErrors.readFull();
    }
  }
  return openCheckout(m, claimed, buyer, {
    line: {
      name: seatName(club),
      taxCode: taxCode(order.kind, club.isWriter),
      amountCents: club.priceCents,
      currency: "usd",
      interval: recurs(club.priceKind) ? (club.priceKind === "yearly" ? "year" : "month") : null,
    },
    successUrl: `${page}?order=${claimed.id}`,
    cancelUrl: page,
    refunds: refundsOf(club, claimed),
  });
}

// Stopping and refunding

/** Stops a seat paid each month or year at the end of the time already paid for. */
export async function cancelOrder(m: Money, userId: string, orderId: string): Promise<W.Order> {
  const order = await ordersRepo.getOrder(m.db, orderId);
  if (!order || order.userId !== userId) throw domainErrors.notFound("Order not found.");
  // The buyer closed the store's sheet, and may now pay another way. A sale that still comes opens the newest asked for again.
  if (order.provider !== "stripe" && order.status === "pending") {
    const letGo = { status: "expired", updatedAt: order.updatedAt } as const;
    await ordersRepo.setOrder(m.db, order.id, letGo, "pending");
    return getOrder(m.db, userId, orderId);
  }
  if (order.kind !== "seat" || !recurs(order.priceKind) || !order.stripeSubscriptionId)
    throw domainErrors.conflict("Only a seat paid each month or year can be canceled.");
  if (order.status !== "paid" && order.status !== "past_due")
    throw domainErrors.conflict("This order has already ended.");
  await m.client.endSubscription(order.stripeSubscriptionId, "period_end");
  await ordersRepo.setOrder(m.db, order.id, { endsAtPeriodEnd: true });
  return getOrder(m.db, userId, orderId);
}

/**
 * Refunds what the rule allows of the order's newest payment, then stops a monthly seat at once. Returns the cents refunded, 0 when
 * the rule allows nothing. The money goes back first: a subscription stopped first would end the order, and an ended order is refunded
 * nothing. The refund is written down here by the code Stripe's own event runs; the five-minute job takes the leader's share back.
 * What was bought in a phone app only its store can give back: the order closes, no leader is paid for it, and its buyer is told to ask.
 * A finished read's seat that is owed only a share stays, as a card's does, until the store reports its refund.
 */
export async function refund(m: Money, order: Order, by: RefundAsk, now: Date): Promise<number> {
  const [payment] = await ordersRepo.listPayments(m.db, [order.id]);
  const cents = await refundable(m.db, order, payment ?? null, by, now);
  if (cents > 0 && order.provider !== "stripe") {
    logEvent("billing_store_refund_owed", { orderId: order.id, cents }, { level: "error" });
    const stays = by === "finished" && cents < payment.amountCents - payment.refundedCents;
    const end = () => [
      ordersRepo.setOrderStmt(m.db, order.id, { status: "expired" }, ["paid", "past_due"]),
      leftLeadersRepo.noLeaderStmt(m.db, payment.id),
      ...boughtRepo.endStmts(m.db, order),
    ];
    await runBatch(m.db, [
      ...(stays ? [] : end()),
      ...(order.userId ? [askStoreNotice(m.db, order, order.userId)] : []),
    ]);
    return 0;
  }
  if (cents > 0 && payment?.stripePaymentIntentId) {
    const total = payment.refundedCents + cents;
    // The total after this refund and the amount: a refund made elsewhere in between changes both, so never the same key
    // with another amount, which Stripe would refuse.
    const key = `${payment.id}:${total}:${cents}`;
    // What Stripe says went back is what is written down, not what was asked for.
    const back = await refundAtStripe(m, payment, cents, key);
    await applyRefund(m.db, payment.stripePaymentIntentId, back, now);
    if (beforeTax(payment, back) < total) {
      logEvent("billing_refund_failed", { orderId: order.id, cents }, { level: "error" });
      throw new Error(`Stripe would not refund ${payment.stripePaymentIntentId}.`);
    }
  }
  // Also when the month was refunded by an earlier try that could not then stop the subscription.
  const refunded = payment ? payment.refundedCents >= payment.amountCents : false;
  const subscriptionId = order.stripeSubscriptionId;
  if (subscriptionId && (cents > 0 || (by !== "buyer" && by !== "leader") || refunded))
    await endOrLeave(m, subscriptionId, { orderId: order.id });
  return payment?.stripePaymentIntentId ? cents : 0;
}

/**
 * Ends a subscription whose money is back or whose owner is leaving. Written down to be ended before Stripe is asked, so neither
 * Stripe failing nor this run dying leaves the next month to be charged: the five-minute job goes on trying.
 */
async function endOrLeave(m: Money, stripeId: string, about: Record<string, string>) {
  await ordersRepo.leaveToEnd(m.db, stripeId);
  try {
    await m.client.endSubscription(stripeId, "now");
    await ordersRepo.endedAtStripe(m.db, stripeId);
  } catch (err) {
    logEvent("billing_end_failed", { ...about, stripeId, error: String(err) }, { level: "error" });
  }
}

/** POST /orders/:id/refund: the buyer by the rule, or the read's leader for any order in it. */
export async function refundOrder(m: Money, userId: string, orderId: string): Promise<W.Order> {
  const order = await ordersRepo.getOrder(m.db, orderId);
  const club = order?.clubId ? await clubsRepo.getClubById(m.db, order.clubId) : null;
  const leads = club?.creatorId === userId;
  if (!order || (order.userId !== userId && !leads))
    throw domainErrors.notFound("Order not found.");
  // A store's sale is the store's to give back: Foxing never holds its buyer's card.
  if (order.provider !== "stripe")
    throw domainErrors.conflict(
      `This was bought in the app, so ${order.provider === "apple" ? "Apple" : "Google"} gives the refund.`,
    );
  const by = leads ? "leader" : "buyer";
  const cents = await refund(m, order, by, new Date());
  // A seat that went back has ended, and its reader's tickets to the coming meetings go back after it, as when they leave. Also when
  // the seat went back in an earlier try that could not then return the tickets.
  const reader = boughtRepo.seatOf(order);
  const seat = order.kind === "seat" || order.kind === "gift";
  if (seat && order.clubId && reader && (cents > 0 || order.status === "refunded"))
    await refundTickets(m, order.clubId, reader);
  if (cents === 0) throw domainErrors.conflict("This order can no longer be refunded.");
  const after = await ordersRepo.getOrder(m.db, orderId);
  return (await orderViews(m.db, [after ?? order], by))[0];
}

/**
 * The person left the club or read, or was removed from it: their open checkouts for its meetings close, and their tickets and
 * shares go back by the rule, which is in full for a meeting still to come.
 */
export async function refundTickets(m: Money, clubId: string, userId: string): Promise<void> {
  const now = new Date();
  const rows = await ordersRepo.listTickets(m.db, clubId, userId);
  for (const order of rows) {
    if (order.status === "pending") await closeCheckout(m, order);
    else await refund(m, order, "removed", now);
  }
}

/** The leader removed a paying reader: what the rule owes them goes back and a monthly seat stops. Returns the cents refunded. */
export async function refundSeat(m: Money, clubId: string, userId: string): Promise<number> {
  const order = await ordersRepo.getSeatOrder(m.db, clubId, userId);
  return order ? refund(m, order, "removed", new Date()) : 0;
}

/**
 * A read is canceled or finished: every order gets back what the refund rule allows, monthly seats stop, and open checkouts close.
 * Ending, its price is taken away (a read's, a club's dues or a writer's membership): each stops at the end of what is paid for, with
 * no refund. Returns how many orders were refunded. Every order is tried, so one Stripe refuses never keeps the rest from their
 * money; the first failure is then thrown, and asking again finishes the job.
 */
export async function closeReadBilling(
  m: Money,
  clubId: string,
  why: "canceled" | "finished" | "ending",
): Promise<number> {
  const now = new Date();
  let refunds = 0;
  const failed: unknown[] = [];
  for (const order of await ordersRepo.listLiveOrdersForRead(m.db, clubId, why)) {
    try {
      // A page whose membership ends still takes support: only its seats close.
      if (why === "ending" && order.kind !== "seat") continue;
      if (order.status === "pending") await closeCheckout(m, order);
      else if (why !== "ending") {
        if ((await refund(m, order, why, now)) > 0) refunds += 1;
      } else if (order.stripeSubscriptionId) {
        await m.client.endSubscription(order.stripeSubscriptionId, "period_end");
      }
    } catch (err) {
      failed.push(err);
    }
  }
  if (failed.length > 0) throw failed[0];
  return refunds;
}

/** Before an account is deleted: nothing may go on charging a card whose owner is gone. */
export async function endBuyerBilling(m: Money, userId: string): Promise<void> {
  // A subscription Stripe will not stop must not keep someone from deleting their account. The log names no reader: they are leaving.
  const end = (id: string) => endOrLeave(m, id, {});
  // Plus by the customer, which also finds a subscription from before orders existed.
  const profile = await profilesRepo.getProfileById(m.db, userId);
  const customerId = profile?.stripeCustomerId;
  const plus = customerId
    ? // Deleting the customer below ends whatever they subscribe to, and is what is tried again if that fails too.
      await m.client.getCurrentSubscription(customerId).catch((err) => {
        logEvent("billing_end_failed", { customerId, error: String(err) }, { level: "error" });
        return null;
      })
    : null;
  if (plus && tierForStatus(plus.status) === "plus") await end(plus.id);
  for (const order of await ordersRepo.listChargeableOrders(m.db, userId)) {
    if (order.stripeSubscriptionId) await end(order.stripeSubscriptionId);
    // A checkout left open in another tab could still be paid by someone who no longer has an account.
    await closeCheckout(m, order);
  }
  // Their cards and details leave Stripe with them, and whatever follows Foxing's Stripe account hears that they are gone. The
  // customer is forgotten here too: should the deletion then fail, the account must not go on naming one Stripe no longer has.
  if (customerId)
    await m.client
      .deleteCustomer(customerId)
      .then(() => profilesRepo.unlinkStripeCustomer(m.db, customerId))
      .catch(async (err) => {
        logEvent("billing_end_failed", { customerId, error: String(err) }, { level: "error" });
        await ordersRepo.leaveToEnd(m.db, customerId);
      });
}

/** The five-minute job's part: what Stripe would not end when its owner left is ended once Stripe will. */
export async function endLeftBilling(m: Money): Promise<void> {
  await each(
    "end_left",
    await ordersRepo.listLeftToEnd(m.db),
    (row) => row.stripeId,
    async ({ stripeId }) => {
      // Deleting a customer cancels their subscriptions (https://docs.stripe.com/api/customers/delete).
      // Should the account's deletion have failed after all, it must not go on naming a customer Stripe no longer has.
      if (stripeId.startsWith("cus_")) {
        await m.client.deleteCustomer(stripeId);
        await profilesRepo.unlinkStripeCustomer(m.db, stripeId);
      } else await m.client.endSubscription(stripeId, "now");
      await ordersRepo.endedAtStripe(m.db, stripeId);
    },
  );
}

/** The open invoices of the reader's subscriptions whose payment failed, and their total. */
async function whatIsDue(m: Money, userId: string) {
  const customerId = (await profilesRepo.getProfileById(m.db, userId))?.stripeCustomerId ?? null;
  const failed = (await ordersRepo.listChargeableOrders(m.db, userId)).flatMap((order) =>
    order.status === "past_due" && order.stripeSubscriptionId ? [order.stripeSubscriptionId] : [],
  );
  const invoices = customerId && failed.length > 0 ? await m.client.listDue(failed) : [];
  return {
    customerId,
    invoices,
    amountCents: invoices.reduce((sum, invoice) => sum + invoice.amountCents, 0),
  };
}

/** GET /billing/due: what the reader is told they owe before they pay it, tax included. */
export async function amountDue(m: Money, userId: string) {
  return { amountCents: (await whatIsDue(m, userId)).amountCents };
}

/**
 * The reader has saved a new card in Stripe's portal: it becomes the card of each subscription of theirs whose payment failed, and
 * what they owe is paid with it now. `amountCents` is the total they were shown: nothing is charged when it is no longer what they
 * owe. Stripe's events write the result down. Returns how many invoices were paid, and how many are still owed.
 */
export async function payWithNewCard(m: Money, userId: string, amountCents: number) {
  const due = await whatIsDue(m, userId);
  if (due.amountCents !== amountCents)
    throw domainErrors.conflict("What you owe has changed. Check the new total.");
  if (!due.customerId || due.invoices.length === 0) return { paid: 0, owed: 0 };
  return m.client.payWhatIsDue(due.customerId, due.invoices).catch((err) => {
    // Stripe answers 409 while the first request with this key is still running.
    if (err instanceof StripeError && err.httpStatus === 409)
      throw domainErrors.conflict("This payment is already being made. Check again in a minute.");
    throw err;
  });
}

/** Closes an order's open checkout, at Stripe and here. A payment that still slips through finds the order closed and goes back. */
export async function closeCheckout(m: Money, order: Order): Promise<void> {
  if (order.status !== "pending") return;
  const { stripeCheckoutId } = order;
  if (stripeCheckoutId)
    await m.client.expireCheckoutSession(stripeCheckoutId).catch((err) => {
      logEvent(
        "billing_end_failed",
        { orderId: order.id, stripeCheckoutId, error: String(err) },
        { level: "error" },
      );
    });
  await ordersRepo.setOrder(m.db, order.id, { status: "expired" }, "pending");
}
