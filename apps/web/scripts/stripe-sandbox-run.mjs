// Walks Foxing's money code through a real Stripe sandbox: the app runs locally (`npm run dev`, local D1), this script acts as
// its readers through the API, pays on Stripe's own checkout page with Stripe's test cards, carries Stripe's events to the local
// webhook, runs the five-minute job, and checks what the app wrote down. The stand-in for Stripe in the tests answers whatever
// the code expects; only Stripe can say what Stripe does.
//
// Before a run, apps/web/.dev.vars holds a sandbox's settings (never a live key; the script refuses one):
//   STRIPE_SECRET_KEY               a sandbox key (sk_test_, rk_test_, or the rkcs_test_ key of `stripe sandboxes create`)
//   STRIPE_WEBHOOK_SECRET           any text: the script signs the events it carries with it
//   STRIPE_CONNECT_WEBHOOK_SECRET   any other text
//   STRIPE_PRICE_MONTHLY, STRIPE_PRICE_ANNUAL   two prices made in that sandbox
//   STRIPE_TAX="off"   Stripe Tax refuses every checkout until the sandbox has a head office address
//   ADMIN_EMAIL="house@sandbox.invalid"         the house account, whose clubs need no leader account
//   BETTER_AUTH_URL="http://localhost:5173"
// Then: npx wrangler d1 migrations apply foxing --local; npm run dev; node scripts/stripe-sandbox-run.mjs [scenario ...]
// With no scenario it runs them all. `connect` needs a sandbox with Connect switched on, which Stripe's claimable sandbox is not.
import { createHmac, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { STRIPE_API_VERSION } from "../../../packages/core/src/billing/stripe-call.ts";

const { writers } = await import("./stripe-sandbox-writers.mjs");
const BASE = "http://localhost:5173";
const vars = Object.fromEntries(
  readFileSync(new URL("../.dev.vars", import.meta.url), "utf8")
    .split("\n")
    .map((line) => line.match(/^([A-Z_]+)="?([^"]*)"?$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
const KEY = vars.STRIPE_SECRET_KEY ?? "";
if (!/^(sk|rk|rkcs)_test_/.test(KEY))
  throw new Error("STRIPE_SECRET_KEY in .dev.vars is not a sandbox key.");

delete process.env.E2E_D1_REMOTE;
process.env.NO_PROXY = "localhost,127.0.0.1";
process.env.E2E_PASSKEY_PRIVATE_KEY ??= generateKeyPairSync("ec", { namedCurve: "P-256" })
  .privateKey.export({ format: "der", type: "pkcs8" })
  .toString("base64");
const { seedAccount } = await import("./e2e-account.mjs");
const { d1, signInWithPasskey } = await import("../e2e/passkey.ts");
const { pay } = await import("./stripe-sandbox-pay.mjs");
const { payout } = await import("./stripe-sandbox-payout.mjs");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let asked = 0;

/** One call to Stripe, as the sandbox's own key. */
async function stripe(method, path, params = {}) {
  asked += 1;
  const fields = new URLSearchParams();
  const add = (v, k) => {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) v.forEach((x, i) => add(x, `${k}[${i}]`));
    else if (typeof v === "object")
      for (const [a, b] of Object.entries(v)) add(b, k ? `${k}[${a}]` : a);
    else fields.append(k, String(v));
  };
  add(params, "");
  const query = method === "GET" && fields.size ? `?${fields}` : "";
  const res = await fetch(`https://api.stripe.com/v1/${path}${query}`, {
    method,
    headers: { authorization: `Bearer ${KEY}`, "stripe-version": STRIPE_API_VERSION },
    ...(method === "GET" ? {} : { body: fields }),
  });
  const body = await res.json();
  if (!res.ok)
    throw new Error(`Stripe ${method} ${path}: ${res.status} ${body.error?.message ?? ""}`);
  return body;
}

// The people. Each run makes its own, so a run never trips over the last one's orders.
const run = Date.now().toString(36);
const cookies = new Map();
const emailOf = (name) =>
  name === "house" ? "house@sandbox.invalid" : `${name}-${run}@sandbox.invalid`;
async function person(name) {
  if (cookies.has(name)) return;
  await seedAccount({
    base: BASE,
    email: emailOf(name),
    name,
    username: `sbx_${name}_${run}`.slice(0, 30),
  });
  // A passkey's counter is the second it signed in, and must go up.
  await sleep(1100);
  cookies.set(name, await signInWithPasskey(BASE, emailOf(name)));
  await api(name, "POST", "/me/adult");
}
async function api(name, method, path, body) {
  await person(name);
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json", cookie: cookies.get(name), origin: BASE },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Not every answer has a body.
  }
  return { status: res.status, json };
}
async function must(name, method, path, body) {
  const res = await api(name, method, path, body);
  if (res.status >= 300)
    throw new Error(`${method} ${path} as ${name}: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
}

/** Carries Stripe's new events to the local webhook, oldest first, signed with the local secret as Stripe signs its own. */
const carried = new Set();
const since = Math.floor(Date.now() / 1000) - 5;
async function events(waitMs = 4000) {
  await sleep(waitMs);
  // Newest first, a page of 100 at a time.
  const data = [];
  for (let page = { has_more: true }; page.has_more; data.push(...page.data))
    page = await stripe("GET", "events", {
      limit: 100,
      created: { gte: since },
      starting_after: data.at(-1)?.id,
    });
  const types = [];
  for (const event of data.reverse()) {
    if (carried.has(event.id)) continue;
    carried.add(event.id);
    const payload = JSON.stringify(event);
    const t = Math.floor(Date.now() / 1000);
    const secret = event.account ? vars.STRIPE_CONNECT_WEBHOOK_SECRET : vars.STRIPE_WEBHOOK_SECRET;
    const v1 = createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
    const res = await fetch(`${BASE}/api/v1/webhooks/stripe`, {
      method: "POST",
      headers: { "stripe-signature": `t=${t},v1=${v1}`, "content-type": "application/json" },
      body: payload,
    });
    // Refused, as when a dispute comes before its payment: Stripe sends it again, and so does the next pass here.
    if (!res.ok) carried.delete(event.id);
    else types.push(event.type);
  }
  return types;
}
/** Events until one of this type has been taken in this scenario, for what Stripe does a little later (a dispute, a renewal). */
let taken = [];
async function eventsUntil(type, tries = 12) {
  for (let i = 0; i < tries && !taken.includes(type); i++)
    taken.push(...(await events(i ? 5000 : 2000)));
  if (!taken.includes(type))
    throw new Error(`Stripe sent no ${type}; it sent ${taken.join(", ") || "nothing"}.`);
  // The next wait for the same type is for a new one.
  taken.splice(taken.indexOf(type), 1);
}

/** The five-minute job, the only place money moves after a payment. */
async function job(cron) {
  const res = await fetch(`${BASE}/cdn-cgi/handler/scheduled?cron=${encodeURIComponent(cron)}`);
  if (!res.ok) throw new Error(`The scheduled jobs answered ${res.status}.`);
  await sleep(1500);
}
const sweep = () => job("*/5 * * * *");

// What the app wrote down, read through its own API, and through D1 where no route shows it.
const orderOf = async (name, id) => (await must(name, "GET", `/orders/${id}`)).order;

const results = [];
function check(what, ok, detail = "") {
  results.push({ what, ok });
  console.log(`${ok ? "  ok  " : "  FAIL"} ${what}${detail ? `: ${detail}` : ""}`);
}

/** A check this sandbox's key is not allowed to make. Anything else that went wrong is still an error. */
function skip(what, err) {
  if (!String(err.message).includes("claimable sandbox key")) throw err;
  console.log(`  skip ${what}: this sandbox's key may not`);
  return null;
}

/** A club of the house's with this price; returns its id. */
async function club(price) {
  const made = await must("house", "POST", "/clubs", {
    name: `Sandbox ${price?.kind ?? "free"} ${run}`,
    visibility: "public",
    ...(price && { price: { currency: "usd", ...price } }),
  });
  return made.club.id;
}
/** One person pays for a seat in the club on Stripe's page; returns the order id once Stripe's events are in. */
async function buy(name, clubId, card) {
  const { url, orderId } = await must(name, "POST", `/reads/${clubId}/checkout`, {});
  await pay(url, card);
  await eventsUntil("checkout.session.completed");
  return orderId;
}

const scenarios = {
  /** A seat paid once: the payment, the card fee Stripe took, and the buyer's own refund inside seven days. */
  async seat() {
    const id = await club({ cents: 1000, kind: "once" });
    const orderId = await buy("ann", id);
    check(
      "a paid checkout marks the order paid",
      (await orderOf("ann", orderId)).status === "paid",
    );
    await sweep();
    const [payment] = d1(
      `select card_fee_cents, fee_cents, transfer_cents from order_payments where order_id='${orderId}'`,
    );
    check("the job reads Stripe's card fee", payment?.card_fee_cents > 0, JSON.stringify(payment));
    check(
      "the house's money stays with Foxing",
      payment?.transfer_cents === 0 && payment?.fee_cents === 1000 - payment?.card_fee_cents,
    );
    await must("ann", "POST", `/orders/${orderId}/refund`);
    await eventsUntil("charge.refunded");
    const after = await orderOf("ann", orderId);
    check(
      "the buyer's refund goes back in full",
      after.status === "refunded" && after.refundedCents === 1000,
      JSON.stringify(after),
    );
  },

  /** Dues by the month on Stripe's test clock: the first payment, stopping, a renewal that fails, the new card that pays it. */
  async dues() {
    const id = await club({ cents: 500, kind: "monthly" });
    await person("bob");
    // A customer on a test clock, so that a month can pass. Stripe's claimable sandbox key may not make one.
    const clock = await stripe("POST", "test_helpers/test_clocks", {
      frozen_time: Math.floor(Date.now() / 1000),
    }).catch((err) => skip("a renewal that fails, and the new card that pays it", err));
    const who = `(SELECT id FROM user WHERE email='${emailOf("bob")}')`;
    if (clock) {
      const made = await stripe("POST", "customers", {
        email: emailOf("bob"),
        test_clock: clock.id,
      });
      d1(`UPDATE profiles SET stripe_customer_id='${made.id}' WHERE id=${who};`);
    }
    const orderId = await buy("bob", id);
    await eventsUntil("invoice.paid");
    const first = await orderOf("bob", orderId);
    check(
      "a subscription's first invoice marks the order paid, with its paid-until date",
      first.status === "paid" && !!first.periodEnd,
      JSON.stringify(first),
    );
    const [{ stripe_subscription_id: sub }] = d1(
      `select stripe_subscription_id from orders where id='${orderId}'`,
    );
    check("the order holds Stripe's subscription", !!sub);
    const [{ stripe_customer_id: customer }] = d1(
      `select stripe_customer_id from profiles where id=${who}`,
    );

    if (clock) {
      // The card on file starts failing, and a month passes.
      const bad = await stripe("POST", "payment_methods/pm_card_chargeCustomerFail/attach", {
        customer,
      });
      await stripe("POST", `subscriptions/${sub}`, { default_payment_method: bad.id });
      await stripe("POST", `test_helpers/test_clocks/${clock.id}/advance`, {
        frozen_time: clock.frozen_time + 32 * 86_400,
      });
      await eventsUntil("invoice.payment_failed", 24);
      const failed = await orderOf("bob", orderId);
      check(
        "a failed renewal marks the order past due",
        failed.status === "past_due",
        failed.status,
      );
      const [seat] = d1(`select status from club_members where club_id='${id}' and user_id=${who}`);
      check(
        "the member keeps the seat, marked past due",
        seat?.status === "past_due",
        seat?.status,
      );

      // What Stripe's "update card" page does: a new card becomes the customer's default. Then Foxing pays what is owed with it.
      const good = await stripe("POST", "payment_methods/pm_card_visa/attach", { customer });
      await stripe("POST", `customers/${customer}`, {
        invoice_settings: { default_payment_method: good.id },
      });
      const shown = await must("bob", "GET", "/billing/due");
      check("what is owed is shown first", shown.amountCents > 0, JSON.stringify(shown));
      const due = await must("bob", "POST", "/billing/pay-due", shown);
      check(
        "the new card pays the open invoice",
        due.paid === 1 && due.owed === 0,
        JSON.stringify(due),
      );
      await eventsUntil("invoice.paid");
      check("the order is paid again", (await orderOf("bob", orderId)).status === "paid");
      const [recovered] = d1(
        `select count(*) n from order_payments where order_id='${orderId}' and recovered=1`,
      );
      check("the recovered payment is marked", recovered.n === 1);
    }

    await must("bob", "POST", `/orders/${orderId}/cancel`);
    const stopping = await stripe("GET", `subscriptions/${sub}`);
    check(
      "stopping sets Stripe to end at the period's end",
      stopping.cancel_at_period_end === true,
    );
    if (clock) await stripe("DELETE", `test_helpers/test_clocks/${clock.id}`);
  },

  /** A bank dispute on a small payment: Foxing accepts it rather than fight, and the order ends up given back. */
  async dispute() {
    const id = await club({ cents: 1000, kind: "once" });
    const orderId = await buy("cat", id, "4000000000000259");
    await eventsUntil("charge.dispute.created");
    const [marked] = d1(
      `select disputed_cents, dispute_id from order_payments where order_id='${orderId}'`,
    );
    check(
      "the dispute is written on the payment",
      marked?.disputed_cents === 1000 && !!marked?.dispute_id,
      JSON.stringify(marked),
    );
    // Stripe's claimable sandbox key may not read or close a dispute: these two need a sandbox of the account's own.
    const dispute = await stripe("GET", `disputes/${marked.dispute_id}`).catch((err) =>
      skip("a small dispute is accepted at Stripe", err),
    );
    if (!dispute) return;
    check("a small dispute is accepted at Stripe", dispute.status === "lost", dispute.status);
    await eventsUntil("charge.dispute.closed");
    const after = await orderOf("cat", orderId);
    check(
      "a lost dispute counts as money given back",
      after.refundedCents === 1000,
      JSON.stringify(after),
    );
  },

  /** A bank's inquiry on a small payment: refunded before it becomes a dispute. */
  async inquiry() {
    const id = await club({ cents: 1000, kind: "once" });
    const orderId = await buy("dee", id, "4000000000001976");
    await eventsUntil("charge.dispute.created");
    await eventsUntil("charge.refunded");
    const after = await orderOf("dee", orderId);
    check(
      "a small inquiry is refunded",
      after.status === "refunded" && after.refundedCents === 1000,
      JSON.stringify(after),
    );
  },

  /** A card network's early fraud warning on a small payment: refunded before the dispute it predicts. */
  async warning() {
    const id = await club({ cents: 1000, kind: "once" });
    const orderId = await buy("eve", id, "4000000000005423");
    await eventsUntil("radar.early_fraud_warning.created");
    await eventsUntil("charge.refunded");
    const after = await orderOf("eve", orderId);
    check(
      "a small fraud warning is refunded",
      after.status === "refunded" && after.refundedCents === 1000,
      JSON.stringify(after),
    );
  },

  /** A seat bought for someone else and claimed by its link, and a donation. */
  async gift() {
    const id = await club({ cents: 1000, kind: "once" });
    await buy("fay", id);
    const gift = await must("fay", "POST", `/reads/${id}/gift`);
    await pay(gift.url);
    await eventsUntil("checkout.session.completed");
    const { gifts } = await must("fay", "GET", `/reads/${id}/gifts`);
    check("a paid gift has a link to send", !!gifts[0]?.code, JSON.stringify(gifts));
    await must("gus", "POST", `/gifts/${gifts[0].code}/claim`);
    const [seat] = d1(
      `select status from club_members where club_id='${id}' and user_id=(select id from user where email='${emailOf("gus")}')`,
    );
    check("claiming the gift seats its reader", seat?.status === "active", seat?.status);

    const give = await must("fay", "POST", `/reads/${id}/give`, { amountCents: 500 });
    await pay(give.url);
    await eventsUntil("checkout.session.completed");
    check("a donation is paid", (await orderOf("fay", give.orderId)).status === "paid");
  },

  /** Foxing Plus: the first payment is taken, Stripe's billing pages open, and deleting the account removes the Stripe customer. */
  async plus() {
    const { url } = await must("hal", "POST", "/billing/checkout", { plan: "monthly" });
    await pay(url);
    await eventsUntil("customer.subscription.created");
    const me = await must("hal", "GET", "/me");
    check(
      "a paid subscription makes the reader Plus",
      me.profile?.subscriptionTier === "plus",
      me.profile?.subscriptionTier,
    );
    const [{ stripe_customer_id: customer }] = d1(
      `select stripe_customer_id from profiles where id=(select id from user where email='${emailOf("hal")}')`,
    );
    const portal = await api("hal", "POST", "/billing/portal");
    check(
      "Stripe's billing page opens",
      portal.status === 200 && !!portal.json?.url,
      `${portal.status}`,
    );
    const card = await api("hal", "POST", "/billing/portal?card=1");
    check(
      "Stripe's update-card page opens",
      card.status === 200 && !!card.json?.url,
      `${card.status}`,
    );
    const gone = await api("hal", "DELETE", "/account");
    check("the account deletes", gone.status < 300, `${gone.status}`);
    const at = await stripe("GET", `customers/${customer}`);
    check("deleting the account deletes the Stripe customer", at.deleted === true);
  },

  async writers() {
    await writers({
      must,
      person,
      api,
      pay,
      eventsUntil,
      check,
      orderOf,
      d1,
      sweep,
      emailOf,
      run,
    });
  },

  /** A club with no price of its own: a donation, and a ticket to a meeting, on Stripe's page. */
  async free() {
    const id = await club(null);
    await must("ivy", "POST", `/reads/${id}/join`, {});
    const { meeting } = await must("house", "POST", `/reads/${id}/meetings`, {
      title: "Night",
      meetingDate: Date.now() + 86_400_000,
    });
    await must("house", "PUT", `/meetings/${meeting.id}/money`, { priceCents: 800 });
    const give = await must("ivy", "POST", `/reads/${id}/give`, { amountCents: 500 });
    await pay(give.url);
    await eventsUntil("checkout.session.completed");
    check("a free club's donation is paid", (await orderOf("ivy", give.orderId)).status === "paid");
    const ticket = await must("ivy", "POST", `/meetings/${meeting.id}/checkout`);
    await pay(ticket.url);
    await eventsUntil("checkout.session.completed");
    check(
      "a free club's meeting ticket is paid",
      (await orderOf("ivy", ticket.orderId)).status === "paid",
    );
  },

  /** A leader's own Stripe account is made and its onboarding page opens. Needs Connect. */
  async connect() {
    const start = await api("lee", "POST", "/me/leader/onboarding");
    check(
      "a leader's Stripe account is made and its onboarding page opens",
      start.status === 200 && !!start.json?.url,
      `${start.status}`,
    );
  },

  /** A leader is paid, when LEADER_ACCOUNT names a sandbox account that has been through Stripe's form. */
  async payout() {
    const account = process.env.LEADER_ACCOUNT;
    if (!account) return console.log("  skip payout: LEADER_ACCOUNT is not set");
    await payout({ account, run, must, buy, sweep, job, check, d1, orderOf, eventsUntil });
  },
};

const chosen = process.argv.slice(2);
for (const name of chosen.length ? chosen : Object.keys(scenarios)) {
  console.log(`\n${name}`);
  taken = [];
  try {
    await scenarios[name]();
  } catch (err) {
    check(`${name} ran to its end`, false, String(err.message ?? err).slice(0, 400));
  }
}
const failed = results.filter((r) => !r.ok);
console.log(
  `\n${results.length - failed.length} of ${results.length} checks passed; ${asked} calls to Stripe by this script.`,
);
process.exit(failed.length ? 1 : 0);
