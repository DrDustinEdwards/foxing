import type * as W from "@foxing/types";
import { DAY_MS } from "../time";

// Plus is $7.99/month or $79.99/year, both with a 7-day free trial (Dustin, 2026-12-03). Price IDs come from Worker env and
// their amounts must match these. The paywall reads its copy from here, so this is the one place to change a price.
export const TRIAL_DAYS = 7;

export type BillingPlan = "monthly" | "annual";

/** What the paywall shows, in cents to avoid float drift. */
export const PLUS_PRICING = { monthlyCents: 799, annualCents: 7999 } as const;

export type BillingPriceConfig = { monthly: string; annual: string };

/** A leader keeps this share of a payment after the card fee; Foxing keeps the rest. */
export const LEADER_SHARE_PERCENT = 90;

/** Stripe charges Foxing for every month a leader is paid out (https://stripe.com/connect/pricing), so a leader is paid once a month, and only once this much is waiting. */
export const MIN_PAYOUT_CENTS = 5000;

/** Less than the minimum is still paid once this long has passed with no payout: Stripe wants a US balance paid out within two years (https://docs.stripe.com/connect/manual-payouts). */
export const PAYOUT_AT_LEAST_DAYS = 365;

/** A leader who deleted their account is paid what Stripe holds for them this long after, less what a refund or a bank may still take back. */
export const LEFT_PAYOUT_DAYS = 30;

/** How long a checkout can be paid. Stripe's shortest is 30 minutes from when the session is made (https://docs.stripe.com/api/checkout/sessions/create), and the order is made a moment before it. */
export const CHECKOUT_MS = 31 * 60_000;

/** How long a seat is held for its buyer: longer than the checkout, so a seat is never given away while it can still be paid for. */
export const SEAT_HOLD_MS = 35 * 60_000;

/** The RevenueCat entitlement that is Foxing Plus; the one in the RevenueCat dashboard must carry this identifier. */
export const PLUS_ENTITLEMENT = "plus";

/**
 * What the phone may show about buying, by its app store and the store's country. A code is as its store gives
 * it: three letters from Apple, two from Google Play. It is here and not in the app so a store's
 * ruling is answered by a deploy, with no app release.
 * - `plusInAppRegions`: where the app sells Plus as an in-app purchase.
 * - `seatLinkRegions`: where the app may show a seat's price and a link to the read's page on the website, which is where seats
 *   are sold. Apple allows the link on its US storefront; Google only inside a paid program, so Android shows neither.
 * - `plusProducts`: the stores' product ids for Plus, the names RevenueCat reports them by.
 */
export const PHONE_BUYING = {
  plusInAppRegions: ["USA", "US"],
  seatLinkRegions: { ios: ["USA"], android: [] },
  plusProducts: {
    ios: { monthly: "app.foxing.plus.monthly", yearly: "app.foxing.plus.yearly" },
    android: { monthly: "plus:monthly", yearly: "plus:yearly" },
  },
} satisfies Pick<W.ReadProfileFields, "plusInAppRegions" | "seatLinkRegions" | "plusProducts">;

/** Apple's App Store or Google Play, when a payment is made inside a phone app by the store's own billing. */
export type Store = "apple" | "google";

/**
 * The prices the phone apps sell at, in cents: each is one product in both stores, named by `storeProduct`. 50 cents apart to $19.99,
 * a dollar to $49.99, five dollars to $199.99, then twenty-five to $499.99.
 */
export const STORE_STEPS: readonly number[] = [
  ...Array.from({ length: 39 }, (_, i) => 99 + i * 50),
  ...Array.from({ length: 30 }, (_, i) => 2099 + i * 100),
  ...Array.from({ length: 30 }, (_, i) => 5499 + i * 500),
  ...Array.from({ length: 12 }, (_, i) => 22499 + i * 2500),
];

/**
 * What a website price costs inside the apps: the price less the card fee it would have paid (2.9% and 30 cents,
 * https://stripe.com/pricing), divided by the 85% a store leaves a business in its 15% program, up to the next step. So the leader
 * earns about the same either way: $10 on the website is $11.49 in the apps. A store that keeps 30% leaves the leader less. Null
 * above the last step, which is sold on the website only.
 */
export function storePriceCents(webCents: number): number | null {
  const need = Math.ceil((webCents - Math.round(webCents * 0.029) - 30) / 0.85);
  return STORE_STEPS.find((step) => step >= need) ?? null;
}

/** The store product sold at a step, and the step a product is sold at (null for any other product, Plus among them). */
export const storeProduct = (cents: number) => `pay_${cents}`;
export function storeProductCents(productId: string | undefined): number | null {
  const cents = Number(/^pay_(\d+)$/.exec(productId ?? "")?.[1]);
  return STORE_STEPS.includes(cents) ? cents : null;
}

/** The most a store keeps of a sale, used when its report of one does not say what it kept. */
export const STORE_FEE_MOST = 0.3;

/**
 * When a store has surely paid Foxing for a sale, after which the leader's share of it is sent. Apple pays within 45 days of the
 * end of its fiscal month (https://developer.apple.com/help/app-store-connect/getting-paid/overview-of-receiving-payments), which
 * ends on a Saturday up to a week before the calendar month does or a few days after; Google pays sooner. So: 51 days after the
 * end of the calendar month the sale's seventh day after falls in.
 */
export function storePaysAt(soldAt: Date): Date {
  const later = new Date(soldAt.getTime() + 7 * DAY_MS);
  return new Date(Date.UTC(later.getUTCFullYear(), later.getUTCMonth() + 1, 1) + 50 * DAY_MS);
}

/** How long an approved reader has to pay for a seat. */
export const APPROVED_PAY_MS = 72 * 60 * 60_000;

/** A self-paced read is refunded on request for this long, to a reader who has finished no more than one chapter. */
export const SELF_PACED_REFUND_MS = 7 * DAY_MS;

/** A leader who finishes a self-paced read owes whoever paid within this long before it what canceling it would. */
export const FINISH_REFUND_MS = 30 * DAY_MS;

const DAYS = SELF_PACED_REFUND_MS / DAY_MS;
const BARELY_READ = "if you have finished no more than one chapter";

/** Said beside Stripe's pay button, before the refund terms. */
export const TERMS_LINE = "By paying you agree to the terms at foxing.app/terms.";

/** The refund rule (domain/refund-rule.ts) in the buyer's words, said before they pay: on the join screen and at Stripe's checkout. */
export function refundTerms(what: {
  kind: string;
  priceKind: string;
  /** Whose seat it is: a read's, a book club's, or a writer's membership. */
  of?: "read" | "club" | "writer";
  selfPaced?: boolean;
}): string {
  if (what.kind === "plus")
    return `You can cancel at any time. Refunds are at Foxing's discretion within ${DAYS} days of a charge.`;
  if (what.kind === "book") return `You can get your money back for ${DAYS} days, ${BARELY_READ}.`;
  if (what.kind === "give") return "This is refunded only if the person it goes to gives it back.";
  if (what.kind === "ticket")
    return "You can get your money back until the meeting begins, and if it is called off.";
  if (what.kind === "gift") return "You can get your money back until someone claims the gift.";
  if (what.priceKind === "group") return "These seats are refunded only if the read is canceled.";
  if (what.of === "club")
    return recurs(what.priceKind)
      ? `You can get your money back for ${DAYS} days after each payment. If the club closes or its leader removes you after that, you get back the unused days.`
      : `You can get your money back for ${DAYS} days after you pay. After that it is not refunded, even if the club closes or its leader removes you.`;
  if (what.of === "writer")
    return "You can get back the month just paid if no chapter has opened in it. If the writer ends your membership, you get back the unused days.";
  const ended = "If the leader cancels the read or removes you";
  if (what.selfPaced)
    return recurs(what.priceKind)
      ? `You can get your money back for ${DAYS} days after each payment, ${BARELY_READ}. ${ended}, you get back the whole month in its first ${DAYS} days and its unused days after that.`
      : `You can get your money back for ${DAYS} days, ${BARELY_READ}. ${ended}, you get it all back ${BARELY_READ}, and otherwise the share for the chapters you had not finished.`;
  return recurs(what.priceKind)
    ? "You can get back the month just paid if no chapter has opened in it."
    : `You can get your money back until the second chapter opens. ${ended} after that, you get back the share for the chapters that had not opened.`;
}

/** How long a school has to pay an invoice for a class's seats. */
export const INVOICE_DAYS = 30;

/** A price paid again each month or year, by a subscription at Stripe, until it is stopped. */
export const recurs = (priceKind: string | null) =>
  priceKind === "monthly" || priceKind === "yearly";

/** The days one payment of a recurring price covers, as a gift of it and a refund of its unused part count them. A year of Plus is stored as `annual`, of a seat as `yearly`. */
export const periodDays = (priceKind: string | null) =>
  priceKind === "yearly" || priceKind === "annual" ? 365 : 30;

/**
 * How long a subscription whose card failed keeps what it paid for while the card is retried: it is ended before a second month
 * would be charged (27 days is inside the shortest month). One that has never been paid, a Plus trial whose first charge failed,
 * gets none.
 */
export const PAST_DUE_DAYS = 27;

/**
 * Stripe's fee for a dispute, taken here as $15, the US card fee (https://stripe.com/pricing has the current one). The leader of a
 * payment its buyer's bank takes back bears it. A dispute or fraud warning for this much or less is never contested, and the money
 * goes back at once: Stripe advises a refund when the payment is at or below the fee
 * (https://docs.stripe.com/disputes/how-disputes-work).
 */
export const DISPUTE_FEE_CENTS = 1500;

/** A writer keeps this share of a finished book sold on their page. */
export const BOOK_SHARE_PERCENT = 80;

/** A shared cost is money the people coming pay back to whoever paid for the room: Foxing takes no fee of it. */
export const sharePercent = (order: { kind: string; priceKind: string }) =>
  order.priceKind === "share"
    ? 100
    : order.kind === "book"
      ? BOOK_SHARE_PERCENT
      : LEADER_SHARE_PERCENT;

/** The least a card can be charged (Stripe's minimum for US dollars): what is left of a shared cost below it counts as covered. */
export const MIN_CHARGE_CENTS = 50;

/** The least and the most a person may give a club at once. */
export const GIVE_CENTS = { min: 100, max: 50_000 } as const;

/** Splits one payment once Stripe has said what the card cost. With no transfer (a house read, or a leader paying for their own class) Foxing keeps it all. */
export function splitPayment(
  amountCents: number,
  cardFeeCents: number,
  transfer: boolean,
  percent = LEADER_SHARE_PERCENT,
): { leaderCents: number; feeCents: number } {
  const afterCard = Math.max(0, amountCents - cardFeeCents);
  const leaderCents = transfer ? Math.floor((afterCard * percent) / 100) : 0;
  return { leaderCents, feeCents: afterCard - leaderCents };
}

/**
 * What Stripe calls each thing sold, which is how it knows whether a state taxes it (https://docs.stripe.com/tax/tax-codes). A place
 * in a read, club or meeting is virtual admission: the code for a meeting in a place needs an address Stripe has checked. Plus's
 * code is on its product in Stripe. A writer's page sells their writing: its membership is a digital book by subscription, and a
 * finished ebook is a digital book.
 */
export const taxCode = (kind: string, writers = false) => {
  if (kind === "give") return "txcd_90000001";
  if (kind === "book") return "txcd_10302000";
  return writers && kind !== "ticket" ? "txcd_10302002" : "txcd_50010005";
};

type Taxed = { amountCents: number; taxCents: number };

/** Of a payment's price before tax, `cents` as Stripe moves it: with its part of the tax. */
export const withTax = (p: Taxed, cents: number) =>
  p.amountCents > 0 ? Math.round((cents * (p.amountCents + p.taxCents)) / p.amountCents) : cents;

/** What Stripe says has moved of a payment, tax and all, as the price before tax: the opposite of `withTax`. */
export const beforeTax = (p: Taxed, cents: number) =>
  p.amountCents > 0 ? Math.round((cents * p.amountCents) / (p.amountCents + p.taxCents)) : cents;

/**
 * What to ask Stripe to give back so that `cents` of a payment have gone back in all. Null is all that is left of it: a refund made in
 * Stripe's dashboard can split a cent of tax otherwise than `withTax` does, and Stripe refuses an ask for a cent more than is left.
 */
export const refundAsk = (p: Taxed & { refundedCents: number }, cents: number) =>
  p.taxCents > 0 && cents >= p.amountCents ? null : withTax(p, cents) - withTax(p, p.refundedCents);

export type StripeEnv = {
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  /** The signing secret of the second webhook endpoint, the one for leaders' connected accounts. Unset until Connect is on. */
  STRIPE_CONNECT_WEBHOOK_SECRET?: string;
  STRIPE_PRICE_MONTHLY?: string;
  STRIPE_PRICE_ANNUAL?: string;
  /** "on" once Stripe Tax is set up: before that Stripe refuses every checkout that asks it for tax. */
  STRIPE_TAX?: string;
};

/** The Stripe settings when all four are set, else null: Plus cannot be bought yet, so billing routes answer 503 and pages offer no upgrade. */
export function stripeSettings(env: StripeEnv): {
  secretKey: string;
  webhookSecrets: string[];
  prices: BillingPriceConfig;
  tax: boolean;
} | null {
  const { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_MONTHLY, STRIPE_PRICE_ANNUAL } =
    env;
  if (!STRIPE_SECRET_KEY || !STRIPE_WEBHOOK_SECRET || !STRIPE_PRICE_MONTHLY || !STRIPE_PRICE_ANNUAL)
    return null;
  return {
    secretKey: STRIPE_SECRET_KEY,
    webhookSecrets: [STRIPE_WEBHOOK_SECRET, env.STRIPE_CONNECT_WEBHOOK_SECRET].filter(
      (secret): secret is string => !!secret,
    ),
    prices: { monthly: STRIPE_PRICE_MONTHLY, annual: STRIPE_PRICE_ANNUAL },
    tax: env.STRIPE_TAX === "on",
  };
}

export function priceIdForPlan(plan: BillingPlan, prices: BillingPriceConfig): string {
  return plan === "annual" ? prices.annual : prices.monthly;
}
