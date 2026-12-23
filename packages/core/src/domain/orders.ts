// Buying: a seat in a read, a class's seats, Plus. An order is opened here and paid by Stripe's event (order-events.ts);
// a refund is asked of Stripe here and written down by the same code its event runs, so the two can never disagree.
import type * as W from "@foxing/types";
import { logEvent } from "@dustinedwards/site-runtime/log";
import {
  type BillingClient,
  type BillingPlan,
  type BillingPriceConfig,
  APPROVED_PAY_MS,
  INVOICE_DAYS,
  PLUS_PRICING,
  SEAT_HOLD_MS,
  StripeError,
  TRIAL_DAYS,
  priceIdForPlan,
  recurs,
  refundAsk,
  taxCode,
  tierForStatus,
  withTax,
} from "../billing";
import type { Db } from "../db";
import { boughtRepo, clubsRepo, ordersRepo, plusRepo, profilesRepo } from "../repositories";
import type { Order } from "../repositories/orders";
import { requireClub } from "./club-guards";
import { domainErrors } from "./errors";
import { owesAsks } from "./seats";
import {
  type Buyer,
  type OpenedCheckout,
  claimOrder,
  priceFor,
  openCheckout,
  clubPage,
  requireOpenTo,
  sells,
  sellsFor,
} from "./checkout";
import { applyRefund } from "./settle";
import { type RefundAsk, refundable } from "./refund-rule";

export type Money = { db: Db; client: BillingClient };
export type { Buyer };

export { APPROVED_PAY_MS };

const { adultRequired, readFull } = domainErrors;

// What the apps see

function view(order: Order, refundableNow: number): W.Order {
  return {
    id: order.id,
    kind: order.kind as W.Order["kind"],
    readId: order.clubId,
    meetingId: order.meetingId,
    provider: order.provider as W.Order["provider"],
    storeOwesRefund:
      order.provider !== "stripe" && order.status === "expired" && order.providerRef !== null,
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
      // A store's sale is the store's to give back.
      const cents = order.provider === "stripe" ? await refundable(db, order, payment, by, now) : 0;
      // With its tax: what goes back to the card.
      return view(order, payment ? withTax(payment, cents) : cents);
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
  // A checkout opened before the store spoke cannot be paid now. Plus is the store's own to sell.
  for (const order of await ordersRepo.listChargeableOrders(m.db, userId))
    if (order.kind !== "plus") await closeCheckout(m, order);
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
  invoice?: { payerName: string; payerEmail: string; payerZip: string };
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
  if (!sells(club) || !club.priceCents || !club.priceKind)
    throw domainErrors.conflict("This read is not selling seats.");
  await requireOpenTo(m.db, club, buyer.userId, now);
  const house = (await sellsFor(m.db, club, buyer.userId, ctx.isAdmin)) === "house";

  const group = club.priceKind === "group";
  const seatCount = group ? input.seatCount : 1;
  if (!seatCount) throw domainErrors.validation("Say how many seats the class needs.");
  const order = {
    kind: "seat",
    clubId,
    priceKind: club.priceKind,
    seatCount,
    // A class is its school's or its leader's to pay for, on the website.
    amountCents: priceFor(buyer, club.priceCents * seatCount, group),
    provider: buyer.store ?? "stripe",
    currency: "usd",
    // The leader who pays for their own class is not then paid for it.
    transfer: house || (group && leads && !input.invoice) ? "none" : "leader",
  };
  const page = clubPage(ctx.origin, club);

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
        taxCode: taxCode(made.kind),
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

  // A month or year bought in a phone app does not renew by itself: its reader buys the next one, which starts when this one ends.
  const again =
    !!buyer.store &&
    seat?.status === "active" &&
    (await plusRepo.storeSeatEnd(m.db, clubId, buyer.userId)) !== null;
  if (!group) {
    if (leads || (seat?.status === "active" && !again) || seat?.status === "past_due")
      throw domainErrors.conflict("You already have a seat in this read.");
    if (seat?.status === "banned") throw domainErrors.forbidden("You were removed from this read.");
    // Approval comes first; the leader's yes is what moves the seat to pending_payment.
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
  }
  const claimed = await claimOrder(m.db, { ...order, userId: buyer.userId }, now);
  if (!group && !again) {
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
      taxCode: taxCode(order.kind),
      amountCents: club.priceCents,
      currency: "usd",
      monthly: recurs(club.priceKind),
      yearly: club.priceKind === "yearly",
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
  // The buyer closed the store's sheet: they may now pay another way. A sale that still comes opens the order again (store-events.ts),
  // and goes to the newest asked for, so letting one go does not count as asking.
  if (order.provider !== "stripe" && order.status === "pending") {
    const { updatedAt } = order;
    await ordersRepo.setOrder(m.db, order.id, { status: "expired", updatedAt }, "pending");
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
 */
export async function refund(m: Money, order: Order, by: RefundAsk, now: Date): Promise<number> {
  const [payment] = await ordersRepo.listPayments(m.db, [order.id]);
  const cents = await refundable(m.db, order, payment ?? null, by, now);
  if (cents > 0 && order.provider !== "stripe")
    logEvent("billing_store_refund_owed", { orderId: order.id, cents }, { level: "error" });
  if (cents > 0 && payment?.stripePaymentIntentId) {
    const total = payment.refundedCents + cents;
    await m.client.createRefund({
      paymentIntentId: payment.stripePaymentIntentId,
      amountCents: refundAsk(payment, total),
      // The total after this refund and the amount: a refund made elsewhere in between changes both, so never the same key
      // with another amount, which Stripe would refuse.
      idempotencyKey: `refund:${payment.id}:${total}:${cents}`,
    });
    await applyRefund(m.db, payment.stripePaymentIntentId, withTax(payment, total), now);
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
  // A store's sale is the store's to give back: Foxing never holds its buyer's card.
  if (order.provider !== "stripe")
    throw domainErrors.conflict(
      `This was bought in the app, so ${order.provider === "apple" ? "Apple" : "Google"} gives the refund.`,
    );
  const by = leads ? "leader" : "buyer";
  const now = new Date();
  const [payment] = await ordersRepo.listPayments(m.db, [order.id]);
  // A seat that goes back ends: its reader's tickets to the coming meetings go back first, as when they leave.
  const reader = boughtRepo.seatOf(order);
  const seat = (order.kind === "seat" || order.kind === "gift") && order.clubId && reader;
  if (seat && (await refundable(m.db, order, payment ?? null, by, now)) > 0)
    await refundTickets(m, order.clubId ?? "", reader);
  if ((await refund(m, order, by, now)) === 0)
    throw domainErrors.conflict("This order can no longer be refunded.");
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

/** The leader removed a paying reader: the unopened share goes back and a monthly seat stops. Returns the cents refunded. */
export async function refundSeat(m: Money, clubId: string, userId: string): Promise<number> {
  const order = await ordersRepo.getSeatOrder(m.db, clubId, userId);
  return order ? refund(m, order, "removed", new Date()) : 0;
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
  // Their cards and details leave Stripe with them, and whatever follows Foxing's Stripe account hears that they are gone. The
  // customer is forgotten here too: should the deletion then fail, the account must not go on naming one Stripe no longer has.
  if (customerId)
    await m.client
      .deleteCustomer(customerId)
      .then(() => profilesRepo.unlinkStripeCustomer(m.db, userId, customerId))
      .catch((err) => {
        logEvent(
          "billing_end_failed",
          { userId, customerId, error: String(err) },
          { level: "error" },
        );
      });
}

/**
 * The reader has saved a new card in Stripe's portal: it becomes the card of each subscription of theirs whose payment failed, and
 * what they owe is paid with it now. Stripe's events write the result down. Returns how many invoices were paid, and how many are
 * still owed.
 */
export async function payWithNewCard(m: Money, userId: string) {
  const profile = await profilesRepo.getProfileById(m.db, userId);
  if (!profile?.stripeCustomerId) return { paid: 0, owed: 0 };
  const due = (await ordersRepo.listChargeableOrders(m.db, userId)).flatMap((order) =>
    order.status === "past_due" && order.stripeSubscriptionId ? [order.stripeSubscriptionId] : [],
  );
  return due.length > 0
    ? m.client.payWhatIsDue(profile.stripeCustomerId, due)
    : { paid: 0, owed: 0 };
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
