// Buying: a seat in a read, a class's seats, Plus. An order is opened here and paid by Stripe's event (order-events.ts);
// a refund is asked of Stripe here and written down by the same code its event runs, so the two can never disagree.
import type * as W from "@foxing/types";
import { eq } from "drizzle-orm";
import {
  type BillingClient,
  type BillingPlan,
  type BillingPriceConfig,
  APPROVED_PAY_MS,
  INVOICE_DAYS,
  PLUS_PRICING,
  SEAT_HOLD_MS,
  SELF_PACED_REFUND_MS,
  StripeError,
  TRIAL_DAYS,
  priceIdForPlan,
  tierForStatus,
} from "../billing";
import type { Db } from "../db";
import { clubsRepo, ordersRepo, paymentsRepo, profilesRepo } from "../repositories";
import type { Order, OrderPayment, ReadClock } from "../repositories/orders";
import { user } from "../schema";
import { requireClub } from "./club-guards";
import { DomainError, domainErrors } from "./errors";
import { applyRefund, settlePayments } from "./order-events";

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

// The refund rule (plan, design check finding 9)

export type RefundAsk = "buyer" | "leader" | "removed" | "canceled";

/**
 * What a refund asked for now returns. The leader may give back all of it at any time. Otherwise: a read with dated chapters is refunded
 * in full until its second chapter opens, and after that only its unopened share when the leader cancels it or removes the reader; a
 * self-paced read in full for seven days to someone who has finished no more than one chapter; a monthly seat for the month just paid,
 * if no chapter has opened in it.
 */
export function refundableCents(a: {
  by: RefundAsk;
  order: Pick<Order, "kind" | "priceKind" | "status">;
  /** The order's newest payment. */
  payment: Pick<OrderPayment, "amountCents" | "refundedCents" | "paidAt"> | null;
  selfPaced: boolean;
  clock: ReadClock;
  finished: number;
  now: number;
}): number {
  if (a.order.kind !== "seat" || !a.payment) return 0;
  if (a.order.status !== "paid" && a.order.status !== "past_due") return 0;
  const left = a.payment.amountCents - a.payment.refundedCents;
  const paidAt = a.payment.paidAt.getTime();
  if (a.by === "leader") return left;
  if (a.order.priceKind === "monthly") return (a.clock.lastOpenedAt ?? 0) < paidAt ? left : 0;
  if (a.selfPaced) return a.now - paidAt <= SELF_PACED_REFUND_MS && a.finished <= 1 ? left : 0;
  if (a.clock.opened < 2 && a.by === "buyer") return left;
  if (a.by === "buyer") return 0;
  const unopened = a.clock.chapters - a.clock.opened;
  const share =
    a.clock.chapters === 0
      ? a.payment.amountCents
      : Math.ceil((a.payment.amountCents * unopened) / a.clock.chapters);
  return Math.max(0, share - a.payment.refundedCents);
}

async function refundable(
  db: Db,
  order: Order,
  payment: OrderPayment | null,
  by: RefundAsk,
  now: Date,
): Promise<number> {
  if (!order.clubId || !payment) return 0;
  const club = await clubsRepo.getClubById(db, order.clubId);
  if (!club) return 0;
  const finished =
    club.selfPaced && order.userId && club.currentBookId && order.priceKind !== "group"
      ? await ordersRepo.chaptersFinished(db, order.userId, club.currentBookId)
      : 0;
  return refundableCents({
    by,
    order,
    payment,
    selfPaced: club.selfPaced,
    clock: await ordersRepo.readClock(db, order.clubId, now),
    finished,
    now: now.getTime(),
  });
}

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

async function views(db: Db, rows: Order[], by: RefundAsk, now = new Date()): Promise<W.Order[]> {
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
  return views(db, await ordersRepo.listOrdersForUser(db, userId), "buyer");
}

/** The buyer's own order; the checkout return page polls it until Stripe's event has arrived. */
export async function getOrder(db: Db, userId: string, orderId: string): Promise<W.Order> {
  const order = await ordersRepo.getOrder(db, orderId);
  if (!order || order.userId !== userId) throw domainErrors.notFound("Order not found.");
  return (await views(db, [order], "buyer"))[0];
}

export async function confirmAdult(db: Db, userId: string): Promise<number> {
  const profile = await profilesRepo.getProfileById(db, userId);
  if (!profile) throw domainErrors.notFound();
  if (profile.adultConfirmedAt) return profile.adultConfirmedAt.getTime();
  const now = new Date();
  await profilesRepo.confirmAdult(db, userId, now);
  return now.getTime();
}

// Checkout

type OpenedCheckout = { url: string; orderId: string };

/**
 * Opens the order's Stripe checkout. The order id is the idempotency key, so a second click, a second tab or a retried request gets
 * the same session back and never a second one. A session Stripe would not open frees the claim.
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
      expiresAt: Math.floor((order.createdAt.getTime() + SEAT_HOLD_MS) / 1000),
    });
    await ordersRepo.setOrder(m.db, order.id, { stripeCheckoutId: opened.id }, "pending");
    return { url: opened.url, orderId: order.id };
  } catch (err) {
    // Stripe answers 409 while the first request with this key is still running.
    if (err instanceof StripeError && err.status === 409) throw checkoutOpen();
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
  const open = await ordersRepo.getPendingOrder(db, values.userId, clubId);
  if (open) {
    const fresh = open.createdAt.getTime() + SEAT_HOLD_MS > now.getTime();
    const same =
      open.priceKind === values.priceKind &&
      open.seatCount === (values.seatCount ?? 1) &&
      open.amountCents === values.amountCents;
    if (fresh && same) return open;
    // A different choice while the first session can still be paid would let both be paid.
    if (fresh) throw checkoutOpen();
    await ordersRepo.setOrder(db, open.id, { status: "expired" }, "pending");
  }
  try {
    return await ordersRepo.insertOrder(db, { ...values, createdAt: now, updatedAt: now });
  } catch {
    // Lost a race with the buyer's other tab, which holds the claim now.
    const theirs = await ordersRepo.getPendingOrder(db, values.userId, clubId);
    if (theirs) return theirs;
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
  // A second checkout would start a second subscription on the same customer.
  if (
    profile?.subscriptionTier === "plus" ||
    ["active", "trialing", "past_due"].includes(profile?.subscriptionStatus ?? "")
  )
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
    // The free trial is for a reader who has never subscribed.
    trialDays: profile?.stripeCustomerId ? null : TRIAL_DAYS,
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
    !club.currency ||
    !club.priceKind
  )
    throw domainErrors.conflict("This read is not selling seats.");
  if (club.finishedAt && !club.selfPaced) throw domainErrors.conflict("This read has finished.");
  const profile = await profilesRepo.getProfileById(m.db, buyer.userId);
  if (!profile?.adultConfirmedAt) throw adultRequired();

  const [leader] = await m.db
    .select({ email: user.email })
    .from(user)
    .where(eq(user.id, club.creatorId))
    .limit(1);
  const house = leader ? ctx.isAdmin(leader.email) : false;
  if (!house && (await paymentsRepo.getLeaderAccount(m.db, club.creatorId))?.status !== "enabled")
    throw payoutsRequired();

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
 * Refunds what the rule allows of the order's newest payment, and stops a monthly seat at once. Returns the cents refunded, 0 when the
 * rule allows nothing. The refund is written down here, by the code Stripe's own event runs, and the leader's share is taken back.
 */
async function refund(m: Money, order: Order, by: RefundAsk, now: Date): Promise<number> {
  const [payment] = await ordersRepo.listPayments(m.db, [order.id]);
  const cents = await refundable(m.db, order, payment ?? null, by, now);
  if (order.stripeSubscriptionId && (cents > 0 || by !== "buyer"))
    await m.client.endSubscription(order.stripeSubscriptionId, "now");
  if (cents === 0 || !payment?.stripePaymentIntentId) return 0;
  const total = payment.refundedCents + cents;
  await m.client.createRefund({
    paymentIntentId: payment.stripePaymentIntentId,
    amountCents: cents,
    idempotencyKey: `refund:${payment.id}:${total}`,
  });
  await applyRefund(m.db, payment.stripePaymentIntentId, total, now);
  await settlePayments(m, now);
  return cents;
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
  return (await views(m.db, [after ?? order], by))[0];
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
 * Finished: monthly seats stop charging and nothing is refunded. Returns how many orders were refunded.
 */
export async function closeReadBilling(
  m: Money,
  clubId: string,
  why: "canceled" | "finished",
): Promise<number> {
  const now = new Date();
  let refunds = 0;
  for (const order of await ordersRepo.listLiveOrdersForRead(m.db, clubId)) {
    if (order.status === "pending") {
      if (order.stripeCheckoutId) await m.client.expireCheckoutSession(order.stripeCheckoutId);
      await ordersRepo.setOrder(m.db, order.id, { status: "expired" }, "pending");
    } else if (why === "canceled") {
      if ((await refund(m, order, "canceled", now)) > 0) refunds += 1;
    } else if (order.stripeSubscriptionId) {
      await m.client.endSubscription(order.stripeSubscriptionId, "now");
    }
  }
  return refunds;
}

/** Before an account is deleted: nothing may go on charging a card whose owner is gone. */
export async function endBuyerBilling(m: Money, userId: string): Promise<void> {
  // Plus by the customer, which also finds a subscription from before orders existed.
  const profile = await profilesRepo.getProfileById(m.db, userId);
  const plus = profile?.stripeCustomerId
    ? await m.client.getCurrentSubscription(profile.stripeCustomerId)
    : null;
  if (plus && tierForStatus(plus.status) === "plus") await m.client.endSubscription(plus.id, "now");
  for (const order of await ordersRepo.listOrdersForUser(m.db, userId)) {
    const live = order.status === "paid" || order.status === "past_due";
    if (live && order.provider === "stripe" && order.stripeSubscriptionId)
      await m.client.endSubscription(order.stripeSubscriptionId, "now");
  }
}
