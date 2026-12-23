// Stripe Connect: a leader's account, their share of a payment (a transfer tied to its charge), taking a share back, and payouts.
import { type StripeCall, StripeError, id } from "./stripe-call";

export type LeaderAccountState = {
  /** The account may receive transfers. */
  transfersActive: boolean;
  payoutsEnabled: boolean;
  /** Stripe has switched something off until the leader gives it more information. */
  restricted: boolean;
  country: string | null;
  currency: string | null;
};

export type LeaderPayout = {
  id: string;
  amountCents: number;
  status: string;
  sentAt: number;
  arrivesAt: number;
};

export interface ConnectClient {
  /**
   * Moves a leader's share of one charge to their account; the money arrives when the charge's does. `group` is the charge's
   * transfer group: a transfer already made in it is found and returned, so the share is sent once even after Stripe has forgotten
   * the key.
   */
  createTransfer(args: {
    group: string | null;
    accountId: string;
    amountCents: number;
    currency: string;
    /** Null for money that did not come by card: the transfer is paid from Foxing's balance and carries `group` itself. */
    chargeId: string | null;
    orderId: string;
    idempotencyKey: string;
  }): Promise<{ id: string }>;
  /** How much of a transfer Stripe has taken back so far, and the leader's account it went to. */
  getTransfer(
    transferId: string,
  ): Promise<{ reversedCents: number; accountId: string; currency: string }>;
  /** False when Stripe would not take the money back because the leader's balance is smaller; any other failure throws. */
  reverseTransfer(args: {
    transferId: string;
    amountCents: number;
    idempotencyKey: string;
  }): Promise<boolean>;
  /** A leader's account, paid out only when Foxing says so. */
  createLeaderAccount(args: {
    email: string;
    name: string;
    idempotencyKey: string;
  }): Promise<{ accountId: string }>;
  /** A single-use link to Stripe's own form or to the leader's Stripe page. */
  createLeaderLink(args: {
    accountId: string;
    to: "onboarding" | "dashboard";
    returnUrl: string;
    refreshUrl: string;
  }): Promise<{ url: string }>;
  getLeaderAccount(accountId: string): Promise<LeaderAccountState>;
  /** What the leader can be paid now, and what is still on its way from charges that have not settled. */
  getLeaderBalance(
    accountId: string,
    currency: string,
  ): Promise<{ availableCents: number; pendingCents: number }>;
  /** Newest first, 50 at a time: more than a month of the daily job can send (https://docs.stripe.com/api/payouts/list). */
  listLeaderPayouts(
    accountId: string,
    after: string | null,
  ): Promise<{ payouts: LeaderPayout[]; nextCursor: string | null }>;
  createLeaderPayout(args: {
    accountId: string;
    amountCents: number;
    currency: string;
    idempotencyKey: string;
  }): Promise<void>;
}

export function connectCalls(call: StripeCall): ConnectClient {
  return {
    // source_transaction ties the transfer to its charge, so it never fails for want of balance and settles when the charge does
    // (https://docs.stripe.com/connect/separate-charges-and-transfers#transfer-availability).
    // Stripe names the group of a transfer tied to a charge itself and gives the charge the same name, so a charge with a group
    // may already have its transfer: that one is the answer, however long ago it was made.
    async createTransfer(a) {
      if (a.group) {
        const made = await call<{ data: { id: string }[] }>("GET", "transfers", {
          transfer_group: a.group,
          destination: a.accountId,
          limit: 1,
        });
        if (made.data[0]) return { id: made.data[0].id };
      }
      const transfer = await call<{ id: string }>(
        "POST",
        "transfers",
        {
          amount: a.amountCents,
          currency: a.currency,
          destination: a.accountId,
          ...(a.chargeId ? { source_transaction: a.chargeId } : { transfer_group: a.group }),
          metadata: { order_id: a.orderId },
        },
        { idempotencyKey: a.idempotencyKey },
      );
      return { id: transfer.id };
    },

    async reverseTransfer(a) {
      try {
        await call(
          "POST",
          `transfers/${id(a.transferId)}/reversals`,
          { amount: a.amountCents },
          { idempotencyKey: a.idempotencyKey },
        );
        return true;
      } catch (err) {
        // https://docs.stripe.com/error-codes#balance-insufficient
        if (err instanceof StripeError && err.stripeCode === "balance_insufficient") return false;
        throw err;
      }
    },

    async getTransfer(transferId) {
      const transfer = await call<{
        amount_reversed: number;
        destination: string;
        currency: string;
      }>("GET", `transfers/${id(transferId)}`);
      return {
        reversedCents: transfer.amount_reversed,
        accountId: transfer.destination,
        currency: transfer.currency,
      };
    },

    // Accounts v2, as Stripe asks of a new platform (https://docs.stripe.com/connect/marketplace/tasks/create): the leader only receives
    // transfers, uses Stripe's Express page, and Foxing pays the fees and covers losses.
    async createLeaderAccount(a) {
      const account = await call<{ id: string }>(
        "POST",
        "v2/core/accounts",
        {
          contact_email: a.email,
          display_name: a.name,
          dashboard: "express",
          identity: { country: "us" },
          defaults: {
            responsibilities: { fees_collector: "application", losses_collector: "application" },
          },
          configuration: {
            recipient: {
              capabilities: { stripe_balance: { stripe_transfers: { requested: true } } },
            },
          },
        },
        { idempotencyKey: a.idempotencyKey },
      );
      // Paid out by Foxing's monthly run, never by Stripe's daily schedule (https://docs.stripe.com/connect/manual-payouts).
      await call(
        "POST",
        "balance_settings",
        { payments: { payouts: { schedule: { interval: "manual" } } } },
        { account: account.id },
      );
      return { accountId: account.id };
    },

    async createLeaderLink(a) {
      const link = await call<{ url: string }>("POST", "v2/core/account_links", {
        account: a.accountId,
        use_case:
          a.to === "onboarding"
            ? {
                type: "account_onboarding",
                account_onboarding: {
                  collection_options: { fields: "eventually_due" },
                  refresh_url: a.refreshUrl,
                  return_url: a.returnUrl,
                },
              }
            : { type: "account_dashboard", account_dashboard: { refresh_url: a.refreshUrl } },
      });
      return { url: link.url };
    },

    // https://docs.stripe.com/connect/marketplace/tasks/onboard: an account is ready when its transfers capability is active.
    async getLeaderAccount(accountId) {
      type Capability = { status?: string } | null;
      const account = await call<{
        identity?: { country?: string | null } | null;
        defaults?: { currency?: string | null } | null;
        configuration?: {
          recipient?: {
            capabilities?: {
              stripe_balance?: { stripe_transfers?: Capability; payouts?: Capability } | null;
            } | null;
          } | null;
        } | null;
      }>("GET", `v2/core/accounts/${id(accountId)}`, {
        include: ["configuration.recipient", "identity", "defaults"],
      });
      const balance = account.configuration?.recipient?.capabilities?.stripe_balance;
      const transfers = balance?.stripe_transfers?.status;
      const payouts = balance?.payouts?.status;
      return {
        transfersActive: transfers === "active",
        payoutsEnabled: payouts === "active",
        restricted: transfers === "restricted" || payouts === "restricted",
        country: account.identity?.country?.toUpperCase() ?? null,
        currency: account.defaults?.currency ?? null,
      };
    },

    async getLeaderBalance(accountId, currency) {
      type Funds = { amount: number; currency: string }[];
      const balance = await call<{ available: Funds; pending: Funds }>(
        "GET",
        "balance",
        {},
        { account: accountId },
      );
      const of = (funds: Funds) => funds.find((b) => b.currency === currency)?.amount ?? 0;
      return { availableCents: of(balance.available), pendingCents: of(balance.pending) };
    },

    async listLeaderPayouts(accountId, after) {
      const page = await call<{
        has_more: boolean;
        data: {
          id: string;
          amount: number;
          status: string;
          created: number;
          arrival_date: number;
        }[];
      }>(
        "GET",
        "payouts",
        { limit: 50, ...(after ? { starting_after: after } : {}) },
        { account: accountId },
      );
      return {
        payouts: page.data.map((p) => ({
          id: p.id,
          amountCents: p.amount,
          status: p.status,
          sentAt: p.created * 1000,
          arrivesAt: p.arrival_date * 1000,
        })),
        nextCursor: page.has_more ? (page.data.at(-1)?.id ?? null) : null,
      };
    },

    async createLeaderPayout(a) {
      await call(
        "POST",
        "payouts",
        { amount: a.amountCents, currency: a.currency },
        { account: a.accountId, idempotencyKey: a.idempotencyKey },
      );
    },
  };
}
