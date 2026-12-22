// Buying: a seat in a read, a class's seats, Plus. An order is opened here and paid by Stripe's event (order-events.ts);
// a refund is asked of Stripe here and written down by the same code its event runs, so the two can never disagree.
import type * as W from "@foxing/types";
import { logEvent } from "@dustinedwards/site-runtime/log";
import {
  type BillingClient,
  type BillingPlan,
  type BillingPriceConfig,
  APPROVED_PAY_MS,
  CHECKOUT_MS,
  INVOICE_DAYS,
  PLUS_PRICING,
  SEAT_HOLD_MS,
  StripeError,
  TRIAL_DAYS,
  priceIdForPlan,
  tierForStatus,
} from "../billing";
import type { Db } from "../db";
import { clubsRepo, ordersRepo, paymentsRepo, profilesRepo } from "../repositories";
import type { Order } from "../repositories/orders";
import { requireClub } from "./club-guards";
import { DomainError, domainErrors } from "./errors";
import { applyRefund } from "./settle";
import { type RefundAsk, refundable } from "./refund-rule";

export type Money = { db: Db; client: BillingClient };
export type Buyer = { userId: string; email: string };

export { APPROVED_PAY_MS };

const adultRequired = () =>
  new DomainError("adult_required", "Confirm that you are 18 or older first.", 403);
const payoutsRequired = () =>
  new DomainError("payouts_required", "This read's leader cannot take payments yet.", 409);
const readFull = () => new DomainError("read_full", "Every seat in this read is taken.", 409);
const checkoutOpen = () =>
  domainErrors.conflict("A checkout is already open. Finish it, or try again in half an hour.");

// What the apps see

function view(order: Order, refundableNow: number): W.Order {
  return {
    id: order.id,
    kind: order.kind as W.Order["kind"],
    readId: order.clubId,
    price: {
      cents: Math.round(order.amountCents / order.seatCount),
      currency: order.currency,
      kind: order.priceKind as W.Order["price"]["kind"],
    },
    seatCount: order.seatCount,
    status: order.status as W.OrderStatus,
    refundedCents: order.refundedCents,
    refundableCents: refundableNow,
    periodEnd: order.periodEnd?.getTime() ?? null,
    endsAtPeriodEnd: order.endsAtPeriodEnd,
    createdAt: order.createdAt.getTime(),
  };
}

/** Orders as the apps see them, with what `by` could have refunded now. */
export async function orderViews(
  db: Db,
  rows: Order[],
  by: RefundAsk,
  now = new Date(),
): Promise<W.Order[]> {
  const payments = await ordersRepo.listPayments(
    db,
    rows.map((o) => o.id),
  );
  // Newest first, so the first payment found for an order is its newest.
  return Promise.all(
    rows.map(async (order) => {
      const payment = payments.find((p) => p.orderId === order.id) ?? null;
      return view(order, await refundable(db, order, payment, by, now));
    }),
  );
}

export async function listOrders(db: Db, userId: string): Promise<W.Order[]> {
  return orderViews(db, await ordersRepo.listOrdersForUser(db, userId), "buyer");
}

/** The buyer's own order; the checkout return page polls it until Stripe's event has arrived. */
export async function getOrder(db: Db, userId: string, orderId: string): Promise<W.Order> {
  const order = await ordersRepo.getOrder(db, orderId);
  if (!order || order.userId !== userId) throw domainErrors.notFound("Order not found.");
  return (await orderViews(db, [order], "buyer"))[0];
}

export async function confirmAdult(db: Db, userId: string): Promise<number> {
  const profile = await profilesRepo.getProfileById(db, userId);
  if (!profile) throw domainErrors.notFound();
  if (profile.storeUnder18At) throw adultRequired();
  if (profile.adultConfirmedAt) return profile.adultConfirmedAt.getTime();
  const now = new Date();
  // Nothing written: the store's signal, or a second tap, got there first. What is stored is the answer.
  if (!(await profilesRepo.confirmAdult(db, userId, now))) return confirmAdult(db, userId);
  return now.getTime();
}

/**
 * The age range the phone's app store gave for the reader. Foxing keeps no age, only whether the store says under 18. A range that
 * says neither (no upper bound and a lower bound under 18) changes nothing.
 */
export async function sendAgeSignal(m: Money, userId: string, signal: W.AgeSignalInput) {
  if (!(await profilesRepo.getProfileById(m.db, userId))) throw domainErrors.notFound();
  const under18 = signal.upperBound !== null && signal.upperBound < 18;
  if (!under18 && !(signal.lowerBound !== null && signal.lowerBound >= 18)) return;
  await profilesRepo.setStoreUnder18(m.db, userId, under18, new Date());
  if (!under18) return;
  // A seat's checkout opened before the store spoke cannot be paid now.
  for (const order of await ordersRepo.listChargeableOrders(m.db, userId))
    if (order.kind === "seat") await closeCheckout(m, order);
}

// Checkout

type OpenedCheckout = { url: string; orderId: string };

/**
 * Opens the order's Stripe checkout. The order id is the idempotency key, so a second click, a second tab or a retried request gets
 * the same session back and never a second one. Only Stripe's plain no frees the claim: after a timeout or a fault at Stripe the
 * session may exist and be paid, so the order stays open for it.
 */
async function openCheckout(
  m: Money,
  order: Order,
  buyer: Buyer,
  session: Pick<
    Parameters<BillingClient["createCheckoutSession"]>[0],
    "line" | "trialDays" | "successUrl" | "cancelUrl"
  >,
): Promise<OpenedCheckout> {
  const profile = await profilesRepo.getProfileById(m.db, buyer.userId);
  try {
    const opened = await m.client.createCheckoutSession({
      ...session,
      orderId: order.id,
      quantity: order.seatCount,
      customerEmail: buyer.email,
      clientReferenceId: buyer.userId,
      existingCustomerId: profile?.stripeCustomerId ?? null,
      idempotencyKey: `checkout:${order.id}`,
      expiresAt: Math.floor((order.createdAt.getTime() + CHECKOUT_MS) / 1000),
    });
    await ordersRepo.setOrder(m.db, order.id, { stripeCheckoutId: opened.id }, "pending");
    return { url: opened.url, orderId: order.id };
  } catch (err) {
    // Stripe answers 409 while the first request with this key is still running.
    if (err instanceof StripeError && err.httpStatus === 409) throw checkoutOpen();
    if (err instanceof StripeError && err.refused)
      await ordersRepo.setOrder(m.db, order.id, { status: "expired" }, "pending");
    throw err;
  }
}

/** The buyer's pending order for this thing, made now or found: the unique index on pending orders is the claim. */
async function claimOrder(
  db: Db,
  values: Parameters<typeof ordersRepo.insertOrder>[1] & { userId: string },
  now: Date,
): Promise<Order> {
  const clubId = values.clubId ?? null;
  const same = (o: Order) =>
    o.priceKind === values.priceKind &&
    o.seatCount === (values.seatCount ?? 1) &&
    o.amountCents === values.amountCents;
  const open = await ordersRepo.getPendingOrder(db, values.userId, clubId);
  if (open) {
    const fresh = open.createdAt.getTime() + SEAT_HOLD_MS > now.getTime();
    if (fresh && same(open)) return open;
    // A different choice while the first session can still be paid would let both be paid.
    if (fresh) throw checkoutOpen();
    await ordersRepo.setOrder(db, open.id, { status: "expired" }, "pending");
  }
  try {
    return await ordersRepo.insertOrder(db, { ...values, createdAt: now, updatedAt: now });
  } catch {
    // Lost a race with the buyer's other tab, which holds the claim now.
    const theirs = await ordersRepo.getPendingOrder(db, values.userId, clubId);
    if (theirs && same(theirs)) return theirs;
    throw checkoutOpen();
  }
}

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
    line: { priceId: priceIdForPlan(plan, prices) },
    // The free trial is for a reader who has never subscribed. Having a Stripe customer does not say so: buying a seat makes one.
    trialDays: profile?.subscriptionStatus ? null : TRIAL_DAYS,
    successUrl: `${origin}/settings?billing=success`,
    cancelUrl: `${origin}/settings?billing=canceled`,
  });
}

export type SeatCheckout = {
  ownCopy?: boolean;
  shareEmail?: boolean;
  code?: string;
  seatCount?: number;
  invoice?: { payerName: string; payerEmail: string };
};

/**
 * Starts paying for a seat, or for a class's seats. `isAdmin` says whether an email is one of Foxing's administrators: a read led by
 * one is a house read, whose money stays with Foxing, so it needs no leader account and its orders make no transfer.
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
  // A link-only read is found by its code or by an invitation, never by its id.
  if (club.visibility === "private" && !leads && !seat && input.code !== club.joinCode)
    throw domainErrors.notFound("Read not found.");
  if (
    !club.publishedAt ||
    club.cancelledAt ||
    !club.priceCents ||
    // One currency for now: the card fee Stripe reports and a leader's debt are both counted in Foxing's own.
    club.currency !== "usd" ||
    !club.priceKind
  )
    throw domainErrors.conflict("This read is not selling seats.");
  if (club.finishedAt && !club.selfPaced) throw domainErrors.conflict("This read has finished.");
  const profile = await profilesRepo.getProfileById(m.db, buyer.userId);
  if (!profile?.adultConfirmedAt) throw adultRequired();

  const pays = await paymentsRepo.paysTo(m.db, club.creatorId, ctx.isAdmin);
  if (!pays) throw payoutsRequired();
  const house = pays === "house";

  const group = club.priceKind === "group";
  const seatCount = group ? input.seatCount : 1;
  if (!seatCount) throw domainErrors.validation("Say how many seats the class needs.");
  const order = {
    kind: "seat",
    clubId,
    priceKind: club.priceKind,
    seatCount,
    amountCents: club.priceCents * seatCount,
    currency: club.currency,
    // The leader who pays for their own class is not then paid for it.
    transfer: house || (group && leads && !input.invoice) ? "none" : "leader",
  };
  const page = `${ctx.origin}/reads/${club.slug ?? club.id}`;

  if (input.invoice) {
    if (!group || !leads)
      throw domainErrors.forbidden("Only a class's leader can ask for an invoice.");
    if (await ordersRepo.hasOpenInvoice(m.db, clubId, input.invoice.payerEmail))
      throw domainErrors.conflict("This payer already has an unpaid invoice for this class.");
    const made = await ordersRepo.insertOrder(m.db, {
      ...order,
      payerName: input.invoice.payerName,
      payerEmail: input.invoice.payerEmail,
    });
    try {
      const invoice = await m.client.createInvoice({
        orderId: made.id,
        ...input.invoice,
        description: `${seatCount} seats in ${club.name}`,
        amountCents: made.amountCents,
        currency: made.currency,
        daysUntilDue: INVOICE_DAYS,
        idempotencyKey: `invoice:${made.id}`,
      });
      await ordersRepo.setOrder(m.db, made.id, { invoiceRef: invoice.id }, "pending");
      return { url: invoice.url, orderId: made.id };
    } catch (err) {
      if (err instanceof StripeError && err.refused)
        await ordersRepo.setOrder(m.db, made.id, { status: "expired" }, "pending");
      throw err;
    }
  }

  if (!group) {
    if (leads || seat?.status === "active" || seat?.status === "past_due")
      throw domainErrors.conflict("You already have a seat in this read.");
    if (seat?.status === "banned") throw domainErrors.forbidden("You were removed from this read.");
    // Approval comes first; the leader's yes is what moves the seat to pending_payment.
    const approved = seat?.status === "pending_payment" || seat?.status === "invited";
    if (
      seat?.status === "requested" ||
      seat?.status === "waitlisted" ||
      (club.memberApproval && !approved)
    )
      throw new DomainError(
        "payment_required",
        "The leader has to approve you before you pay.",
        409,
      );
  }
  const claimed = await claimOrder(m.db, { ...order, userId: buyer.userId }, now);
  if (!group) {
    const held = await ordersRepo.holdSeat(m.db, {
      clubId,
      userId: buyer.userId,
      payBy: new Date(claimed.createdAt.getTime() + SEAT_HOLD_MS),
      ownCopy: input.ownCopy ?? false,
      shareEmail: input.shareEmail ?? false,
    });
    if (!held) {
      await ordersRepo.setOrder(m.db, claimed.id, { status: "expired" }, "pending");
      throw readFull();
    }
  }
  return openCheckout(m, claimed, buyer, {
    line: {
      name: group ? `Seat in ${club.name} (class)` : `Seat in ${club.name}`,
      amountCents: club.priceCents,
      currency: club.currency,
      monthly: club.priceKind === "monthly",
    },
    trialDays: null,
    successUrl: `${page}?order=${claimed.id}`,
    cancelUrl: page,
  });
}

// Stopping and refunding

/** Stops a monthly seat at the end of the month already paid for. */
export async function cancelOrder(m: Money, userId: string, orderId: string): Promise<W.Order> {
  const order = await ordersRepo.getOrder(m.db, orderId);
  if (!order || order.userId !== userId) throw domainErrors.notFound("Order not found.");
  if (order.kind !== "seat" || order.priceKind !== "monthly" || !order.stripeSubscriptionId)
    throw domainErrors.conflict("Only a monthly seat can be canceled.");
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
 */
async function refund(m: Money, order: Order, by: RefundAsk, now: Date): Promise<number> {
  const [payment] = await ordersRepo.listPayments(m.db, [order.id]);
  const cents = await refundable(m.db, order, payment ?? null, by, now);
  if (cents > 0 && payment?.stripePaymentIntentId) {
    const total = payment.refundedCents + cents;
    await m.client.createRefund({
      paymentIntentId: payment.stripePaymentIntentId,
      amountCents: cents,
      // The total after this refund and the amount: a refund made elsewhere in between changes both, so never the same key
      // with another amount, which Stripe would refuse.
      idempotencyKey: `refund:${payment.id}:${total}:${cents}`,
    });
    await applyRefund(m.db, payment.stripePaymentIntentId, total, now);
  }
  // Also when the month was refunded by an earlier try that could not then stop the subscription.
  const refunded = payment ? payment.refundedCents >= payment.amountCents : false;
  if (order.stripeSubscriptionId && (cents > 0 || by !== "buyer" || refunded))
    await m.client.endSubscription(order.stripeSubscriptionId, "now");
  return payment?.stripePaymentIntentId ? cents : 0;
}

/** POST /orders/:id/refund: the buyer by the rule, or the read's leader for any order in it. */
export async function refundOrder(m: Money, userId: string, orderId: string): Promise<W.Order> {
  const order = await ordersRepo.getOrder(m.db, orderId);
  const club = order?.clubId ? await clubsRepo.getClubById(m.db, order.clubId) : null;
  const leads = club?.creatorId === userId;
  if (!order || (order.userId !== userId && !leads))
    throw domainErrors.notFound("Order not found.");
  const by = leads ? "leader" : "buyer";
  if ((await refund(m, order, by, new Date())) === 0)
    throw domainErrors.conflict("This order can no longer be refunded.");
  const after = await ordersRepo.getOrder(m.db, orderId);
  return (await orderViews(m.db, [after ?? order], by))[0];
}

/** The leader removed a paying reader: the unopened share goes back and a monthly seat stops. Returns the cents refunded. */
export async function refundSeat(m: Money, clubId: string, userId: string): Promise<number> {
  const order = await ordersRepo.getSeatOrder(m.db, clubId, userId);
  return order ? refund(m, order, "removed", new Date()) : 0;
}

/** A reader left a read of their own accord: a monthly seat stops charging, and nothing is refunded. */
export async function stopSeatBilling(m: Money, clubId: string, userId: string): Promise<void> {
  const order = await ordersRepo.getSeatOrder(m.db, clubId, userId);
  if (order?.stripeSubscriptionId)
    await m.client.endSubscription(order.stripeSubscriptionId, "now");
}

/**
 * A read ends. Canceled: every paid seat and class gets its unopened share back, monthly seats stop, and open checkouts close.
 * Finished: monthly seats stop charging and nothing is refunded. Returns how many orders were refunded. Every order is tried, so
 * one Stripe refuses never keeps the rest from their money; the first failure is then thrown, and asking again finishes the job.
 */
export async function closeReadBilling(
  m: Money,
  clubId: string,
  why: "canceled" | "finished",
): Promise<number> {
  const now = new Date();
  let refunds = 0;
  const failed: unknown[] = [];
  for (const order of await ordersRepo.listLiveOrdersForRead(m.db, clubId)) {
    try {
      if (order.status === "pending") {
        if (order.stripeCheckoutId) await m.client.expireCheckoutSession(order.stripeCheckoutId);
        if (order.invoiceRef) await m.client.voidInvoice(order.invoiceRef);
        await ordersRepo.setOrder(m.db, order.id, { status: "expired" }, "pending");
      } else if (why === "canceled") {
        if ((await refund(m, order, "canceled", now)) > 0) refunds += 1;
      } else if (order.stripeSubscriptionId) {
        await m.client.endSubscription(order.stripeSubscriptionId, "now");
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
  // A subscription Stripe will not stop must not keep someone from deleting their account; it is logged for a person to stop.
  const end = (id: string) =>
    m.client.endSubscription(id, "now").catch((err) => {
      logEvent(
        "billing_end_failed",
        { userId, subscriptionId: id, error: String(err) },
        { level: "error" },
      );
    });
  // Plus by the customer, which also finds a subscription from before orders existed.
  const profile = await profilesRepo.getProfileById(m.db, userId);
  const customerId = profile?.stripeCustomerId;
  const plus = customerId
    ? await m.client.getCurrentSubscription(customerId).catch((err) => {
        logEvent(
          "billing_end_failed",
          { userId, customerId, error: String(err) },
          { level: "error" },
        );
        return null;
      })
    : null;
  if (plus && tierForStatus(plus.status) === "plus") await end(plus.id);
  for (const order of await ordersRepo.listChargeableOrders(m.db, userId)) {
    if (order.stripeSubscriptionId) await end(order.stripeSubscriptionId);
    // A checkout left open in another tab could still be paid by someone who no longer has an account.
    await closeCheckout(m, order);
  }
}

/** Closes an order's open checkout, at Stripe and here. A payment that still slips through finds the order closed and goes back. */
async function closeCheckout(m: Money, order: Order): Promise<void> {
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
