// Stripe and the phone stores are the source of truth; profiles carries the tier and status their orders give (repositories/plus.ts).
// billing_events is the
// idempotency ledger: one row per event id, so a duplicate delivery is a no-op.
import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { bool, cascadeFk, createdAt, idPk, ts, updatedAt } from "./_helpers";
import { user } from "./auth";
import { books } from "./catalog";
import { clubMeetings, clubs } from "./clubs";

export const billingEvents = sqliteTable("billing_events", {
  id: text("id").primaryKey(), // Stripe event id (evt_...)
  type: text("type").notNull(),
  createdAt: createdAt(),
});

// One row per thing bought: a seat, a gift, a ticket, a donation, an ebook, or Plus. A financial record, so it outlives the buyer's account and the read.
export const orders = sqliteTable(
  "orders",
  {
    id: idPk(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }), // null: their account is deleted
    kind: text("kind").notNull(), // seat | plus | gift | ticket | give | book
    clubId: text("club_id").references(() => clubs.id, { onDelete: "set null" }),
    priceKind: text("price_kind").notNull(), // once | monthly | yearly | annual | share
    amountCents: integer("amount_cents").notNull(),
    feeCents: integer("fee_cents").notNull().default(0), // Foxing's share
    cardFeeCents: integer("card_fee_cents").notNull().default(0), // the payment provider's
    currency: text("currency").notNull(),
    refundedCents: integer("refunded_cents").notNull().default(0),
    status: text("status").notNull().default("pending"), // pending | paid | past_due | cancelled | refunded | disputed | expired // codespell:ignore
    transfer: text("transfer").notNull().default("leader"), // leader | none: a house read
    periodEnd: ts("period_end"),
    endsAtPeriodEnd: bool("ends_at_period_end").notNull().default(false),
    provider: text("provider").notNull().default("stripe"), // stripe | apple | google
    providerRef: text("provider_ref"),
    stripeCheckoutId: text("stripe_checkout_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    meetingId: text("meeting_id").references(() => clubMeetings.id, { onDelete: "set null" }), // a ticket, or a share of a cost
    bookId: text("book_id").references(() => books.id, { onDelete: "set null" }), // a finished ebook
    forUserId: text("for_user_id").references(() => user.id, { onDelete: "set null" }), // who a gifted seat is for, once claimed
    giftCode: text("gift_code"),
    chaptersFinished: integer("chapters_finished"), // of a read's, counted when its reader's account was deleted, for a later refund
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("orders_user_idx").on(t.userId, t.createdAt),
    index("orders_club_idx").on(t.clubId),
    uniqueIndex("orders_provider_ref_uq").on(t.provider, t.providerRef),
    uniqueIndex("orders_checkout_uq").on(t.stripeCheckoutId),
    uniqueIndex("orders_gift_code_uq").on(t.giftCode),
    uniqueIndex("orders_pending_meeting_uq")
      .on(t.userId, t.meetingId)
      .where(sql`status = 'pending' AND meeting_id IS NOT NULL`),
    index("orders_book_idx").on(t.bookId),
    index("orders_meeting_idx").on(t.meetingId),
    index("orders_for_user_idx").on(t.forUserId),
    uniqueIndex("orders_pending_book_uq")
      .on(t.userId, t.bookId)
      .where(sql`status = 'pending' AND book_id IS NOT NULL`),
    uniqueIndex("orders_subscription_uq").on(t.stripeSubscriptionId),
    uniqueIndex("orders_payment_intent_uq").on(t.stripePaymentIntentId),
    // The checkout claim: one open order per person and thing bought. Two indexes, so two orders whose reads are gone never collide.
    uniqueIndex("orders_pending_seat_uq")
      .on(t.userId, t.clubId)
      .where(sql`status = 'pending' AND kind = 'seat'`),
    uniqueIndex("orders_pending_plus_uq")
      .on(t.userId)
      .where(sql`status = 'pending' AND kind = 'plus'`),
    index("orders_status_idx").on(t.status, t.updatedAt),
  ],
);

// Each payment of an order: the one payment of a seat bought once, or each month of a monthly one. The leader's transfer belongs to the payment.
export const orderPayments = sqliteTable(
  "order_payments",
  {
    id: idPk(),
    orderId: cascadeFk("order_id", () => orders.id),
    stripeInvoiceId: text("stripe_invoice_id"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    // Before sales tax, as is every other figure here except the card fee: the tax is the state's, never a leader's or Foxing's.
    amountCents: integer("amount_cents").notNull(),
    taxCents: integer("tax_cents").notNull().default(0),
    feeCents: integer("fee_cents").notNull().default(0),
    cardFeeCents: integer("card_fee_cents").notNull().default(0),
    refundedCents: integer("refunded_cents").notNull().default(0),
    // Who led the read when this was paid, so the share and any debt stay theirs after a handover. Null: Foxing keeps it all,
    // unless the leader has deleted their account since, when `leaderAccount` is their Stripe account.
    leaderId: text("leader_id").references(() => user.id, { onDelete: "set null" }),
    leaderAccount: text("leader_account"),
    // What is sent to the leader: their share less what they owed. Null until the split is written; the difference was kept for debt.
    transferCents: integer("transfer_cents"),
    stripeTransferId: text("stripe_transfer_id"),
    reversedCents: integer("reversed_cents").notNull().default(0), // of the leader's share, taken back from Stripe for refunds
    debtCents: integer("debt_cents").notNull().default(0), // of what the leader must give back, what Stripe could not take back
    paidAt: ts("paid_at").notNull(),
    // A sale by a phone store: when the store has paid Foxing for it, before which no share is sent. Null: paid by card.
    payableAt: ts("payable_at"),
    settledAt: ts("settled_at"), // when Stripe's card fee was read, the split written and the transfer sent
    triedAt: ts("tried_at"), // when the five-minute job last took this payment up: its claim, and its place in the queue
    disputedCents: integer("disputed_cents"), // what the buyer's bank is asking back while its dispute is undecided; null otherwise
    disputeId: text("dispute_id"), // the last dispute heard of, so its opening, arriving after its end, opens nothing
    disputeFeeCents: integer("dispute_fee_cents").notNull().default(0), // Stripe's fees for disputes the buyer won, which the leader bears
    recovered: bool("recovered").notNull().default(false), // paid after its card had failed, while the order was past due
  },
  (t) => [
    index("order_payments_order_idx").on(t.orderId),
    index("order_payments_leader_idx").on(t.leaderId),
    index("order_payments_leader_account_idx").on(t.leaderAccount),
    uniqueIndex("order_payments_invoice_uq").on(t.stripeInvoiceId),
    uniqueIndex("order_payments_payment_intent_uq").on(t.stripePaymentIntentId),
    index("order_payments_unsettled_idx")
      .on(t.triedAt, t.paidAt)
      .where(sql`settled_at IS NULL`),
    index("order_payments_refunded_idx")
      .on(t.triedAt, t.paidAt)
      .where(sql`refunded_cents > 0`),
  ],
);

// A leader's Stripe Connect account, projected from Stripe.
export const leaderAccounts = sqliteTable("leader_accounts", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  stripeAccountId: text("stripe_account_id").notNull().unique(),
  status: text("status").notNull().default("incomplete"), // incomplete | enabled | restricted
  payoutsEnabled: bool("payouts_enabled").notNull().default(false),
  country: text("country"),
  currency: text("currency"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// A subscription being stopped because its owner deleted their Foxing account or its money went back, or a customer Stripe would
// not delete: the five-minute job tries again until Stripe has let it go. `left_at` is when it was last tried.
export const leftBilling = sqliteTable("left_billing", {
  stripeId: text("stripe_id").primaryKey(),
  leftAt: ts("left_at").notNull(),
});

// The Stripe account of a leader who deleted their Foxing account, kept until the payout job has paid out all that Stripe holds for them.
export const leftLeaders = sqliteTable("left_leaders", {
  stripeAccountId: text("stripe_account_id").primaryKey(),
  currency: text("currency"),
  leftAt: ts("left_at").notNull(),
});
