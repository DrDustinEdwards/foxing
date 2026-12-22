// What the money suites share: a stand-in for Stripe that records what it was asked and answers from what a test set, and the rows a
// paid read needs.
import { env } from "cloudflare:test";
import {
  type BillingClient,
  type BillingSubscriptionLite,
  createDb,
  orderEvents,
  schema,
} from "@foxing/core";
import { and, eq } from "drizzle-orm";
import { beforeEach, expect } from "vitest";
import { callApi, seedBook, seedUser, testApi } from "./test-api";

type StripeEvent = Awaited<ReturnType<BillingClient["verifyWebhook"]>>;

export const db = () => createDb(env.DB);
export const DAY = 24 * 60 * 60_000;

/** Stripe as these tests need it: it records what it was asked and answers from what a test set. */
export function fakeStripe() {
  const asked = {
    sessions: [] as Parameters<BillingClient["createCheckoutSession"]>[0][],
    expired: [] as string[],
    invoices: [] as Call[],
    ended: [] as { id: string; when: string }[],
    refunds: [] as Call[],
    transfers: [] as Call[],
    reversals: [] as Call[],
    accounts: [] as Call[],
    payouts: [] as Call[],
  };
  const set = {
    event: null as StripeEvent | null,
    subs: new Map<string, Partial<BillingSubscriptionLite>>(),
    current: undefined as Partial<BillingSubscriptionLite> | null | undefined,
    cardFeeCents: 59 as number | null,
    refunded: new Map<string, number>(),
    refuseReversal: false,
    failCheckout: false,
    leaderReady: true,
    balanceCents: 0,
    payoutList: [] as { id: string; amountCents: number; status: string; arrivesAt: number }[],
  };
  const sub = (
    id: string,
    over: Partial<BillingSubscriptionLite> = {},
  ): BillingSubscriptionLite => ({
    id,
    status: "active",
    currentPeriodEnd: 1_900_000_000,
    customerId: "cus_1",
    cancelAtPeriodEnd: false,
    orderId: null,
    plusPlan: null,
    ...over,
  });
  const client: BillingClient = {
    async createCheckoutSession(a) {
      if (set.failCheckout) throw new Error("Stripe is down");
      asked.sessions.push(a);
      return { id: `cs_${a.orderId}`, url: "https://stub.stripe/checkout" };
    },
    async expireCheckoutSession(id) {
      asked.expired.push(id);
    },
    async createPortalSession() {
      return { url: "https://stub.stripe/portal" };
    },
    async createInvoice(a) {
      asked.invoices.push(a);
      return { id: `in_${a.orderId}`, url: "https://stub.stripe/invoice" };
    },
    async verifyWebhook() {
      if (!set.event) throw new Error("bad signature");
      return set.event;
    },
    async getSubscription(id) {
      return sub(id, set.subs.get(id));
    },
    async getCurrentSubscription(customerId) {
      if (set.current === null) return null;
      return sub(set.current?.id ?? "sub_plus", {
        plusPlan: "monthly",
        customerId,
        ...set.current,
      });
    },
    async endSubscription(id, when) {
      asked.ended.push({ id, when });
    },
    async getInvoicePayment(invoiceId) {
      return `pi_${invoiceId}`;
    },
    async getPayment(paymentIntentId) {
      return {
        chargeId: `ch_${paymentIntentId}`,
        amountCents: 0,
        cardFeeCents: set.cardFeeCents,
        refundedCents: set.refunded.get(paymentIntentId) ?? 0,
      };
    },
    async createRefund(a) {
      asked.refunds.push(a);
    },
    async createTransfer(a) {
      asked.transfers.push(a);
      return { id: `tr_${asked.transfers.length}` };
    },
    async reverseTransfer(a) {
      asked.reversals.push(a);
      return !set.refuseReversal;
    },
    async createLeaderAccount(a) {
      asked.accounts.push(a);
      return { accountId: "acct_new" };
    },
    async createLeaderLink(a) {
      return { url: `https://stub.stripe/${a.to}` };
    },
    async getLeaderAccount() {
      return {
        transfersActive: set.leaderReady,
        payoutsEnabled: set.leaderReady,
        restricted: false,
        country: "US",
        currency: "usd",
      };
    },
    async getLeaderBalance() {
      return set.balanceCents;
    },
    async listLeaderPayouts() {
      return { payouts: set.payoutList, nextCursor: null };
    },
    async createLeaderPayout(a) {
      asked.payouts.push(a);
    },
  };
  const api = testApi({
    resolveBilling: () => ({
      client,
      prices: { monthly: "price_monthly", annual: "price_annual" },
    }),
  });
  const m = { db: db(), client };
  let n = 0;
  /** One Stripe event, through the same code the webhook route runs. */
  const send = (type: string, object: Call, account: string | null = null) =>
    orderEvents.handleStripeEvent(m, { id: `evt_${++n}_${type}`, type, object, account });
  return { asked, set, client, api, m, send };
}

export type Call = Record<string, unknown>;
export type Fake = ReturnType<typeof fakeStripe>;

export async function adult(id: string, values: Partial<typeof schema.profiles.$inferInsert> = {}) {
  await seedUser(id, "free", { adultConfirmedAt: new Date(), ...values });
}

/** A published, priced read led by `leader`, who can be paid. */
export async function seedRead(
  id: string,
  values: Partial<typeof schema.clubs.$inferInsert> = {},
  leader = "leader",
) {
  const d = db();
  if (!(await d.select().from(schema.user).where(eq(schema.user.id, leader))).length) {
    await adult(leader);
    await d.insert(schema.leaderAccounts).values({
      userId: leader,
      stripeAccountId: `acct_${leader}`,
      status: "enabled",
      payoutsEnabled: true,
      currency: "usd",
    });
  }
  await d.insert(schema.clubs).values({
    id,
    name: `Read ${id}`,
    creatorId: leader,
    priceCents: 1000,
    currency: "usd",
    priceKind: "once",
    publishedAt: new Date(),
    ...values,
  });
}

/** Gives the read `opened` chapters already open and `closed` still to come. */
export async function seedChapters(
  readId: string,
  opened: number,
  closed: number,
  at = Date.now() - DAY,
) {
  await seedBook(`book_${readId}`);
  const d = db();
  for (let i = 0; i < opened + closed; i++) {
    const chapterId = `${readId}_ch${i}`;
    await d.insert(schema.bookChapters).values({
      id: chapterId,
      bookId: `book_${readId}`,
      position: i,
      title: `Chapter ${i + 1}`,
      href: `c${i}.xhtml`,
    });
    await d.insert(schema.readChapters).values({
      clubId: readId,
      chapterId,
      position: i,
      opensAt: new Date(i < opened ? at : Date.now() + 30 * DAY),
    });
  }
}

export const post = (f: Fake, path: string, user: string, body: unknown = {}) =>
  callApi(f.api, path, { method: "POST", user, body });

export async function json<T = Record<string, never>>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

/** Starts a seat checkout and returns its order id. */
export async function startSeat(f: Fake, readId: string, user: string, body: unknown = {}) {
  const res = await post(f, `/reads/${readId}/checkout`, user, body);
  expect(res.status).toBe(200);
  return (await json<{ orderId: string }>(res)).orderId;
}

/** Stripe says a checkout was paid. */
export const paid = (f: Fake, orderId: string, extra: Call = {}) =>
  f.send("checkout.session.completed", {
    id: `cs_${orderId}`,
    payment_status: "paid",
    metadata: { order_id: orderId },
    customer: `cus_${orderId}`,
    payment_intent: `pi_${orderId}`,
    ...extra,
  });

/** A reader with a paid seat in the read; returns the order id. */
export async function buySeat(f: Fake, readId: string, user: string) {
  await adult(user);
  const orderId = await startSeat(f, readId, user);
  await paid(f, orderId);
  return orderId;
}

export const orderOf = async (id: string) =>
  (await db().select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
export const paymentsOf = (orderId: string) =>
  db().select().from(schema.orderPayments).where(eq(schema.orderPayments.orderId, orderId));
export const profileOf = async (id: string) =>
  (await db().select().from(schema.profiles).where(eq(schema.profiles.id, id)))[0];
export const seatOf = async (clubId: string, userId: string) =>
  (
    await db()
      .select()
      .from(schema.clubMembers)
      .where(and(eq(schema.clubMembers.clubId, clubId), eq(schema.clubMembers.userId, userId)))
  )[0];
export const leaderOf = async (userId: string) =>
  (
    await db().select().from(schema.leaderAccounts).where(eq(schema.leaderAccounts.userId, userId))
  )[0];

beforeEach(async () => {
  const d = db();
  for (const table of [
    schema.billingEvents,
    schema.notifications,
    schema.orderPayments,
    schema.orders,
    schema.leaderAccounts,
    schema.readChapters,
    schema.clubMembers,
    schema.clubs,
    schema.bookChapters,
    schema.books,
    schema.profiles,
    schema.user,
  ])
    await d.delete(table);
});
