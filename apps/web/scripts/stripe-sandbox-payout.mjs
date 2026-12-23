// A leader is paid: the share sent after a sale, taken back after a refund, and paid out to their bank. Needs a sandbox with
// Connect on and, in LEADER_ACCOUNT, one of its accounts that has been through Stripe's sign-up form (the form asks a person).
export async function payout({
  account,
  run,
  must,
  buy,
  sweep,
  job,
  check,
  sql,
  orderOf,
  eventsUntil,
}) {
  await must("lee", "POST", "/me/leader/onboarding");
  const user = `(select id from user where email='lee-${run}@sandbox.invalid')`;
  sql(`delete from leader_accounts where stripe_account_id='${account}'`);
  sql(`update leader_accounts set stripe_account_id='${account}' where user_id=${user}`);
  const { account: leader } = await must("lee", "GET", "/me/leader");
  // The job takes a payment up again only after four minutes; the run cannot wait them.
  const sweepNow = async () => {
    sql("update order_payments set tried_at=null");
    await sweep();
  };
  // What an earlier run left to take back goes first.
  await sweepNow();
  check(
    "Stripe says the leader can be paid",
    leader.status === "enabled" && leader.payoutsEnabled,
    JSON.stringify(leader),
  );
  const before = (await must("lee", "GET", "/me/leader/payouts")).balanceCents;

  const { club } = await must("lee", "POST", "/clubs", {
    name: `Sandbox paid ${run}`,
    visibility: "public",
    price: { currency: "usd", cents: 8000, kind: "once" },
  });
  // Stripe's card whose money is free to move at once.
  const card = "4000000000000077";
  const kept = await buy("ann", club.id, card);
  const returned = await buy("bob", club.id, card);
  await sweepNow();
  const paymentOf = (id) =>
    sql(
      `select card_fee_cents, fee_cents, transfer_cents, reversed_cents, debt_cents, stripe_transfer_id from order_payments where order_id='${id}'`,
    )[0];
  const sent = paymentOf(kept);
  check(
    "the leader's 90% is sent to their account",
    !!sent?.stripe_transfer_id &&
      sent.transfer_cents === Math.floor((8000 - sent.card_fee_cents) * 0.9),
    JSON.stringify(sent),
  );
  await must("bob", "POST", `/orders/${returned}/refund`);
  await eventsUntil("charge.refunded");
  await sweepNow();
  const back = paymentOf(returned);
  check(
    "a refund takes the leader's share back",
    (await orderOf("bob", returned)).status === "refunded" &&
      back.reversed_cents === back.transfer_cents &&
      // The leader bears the refund's card fee, out of their next share.
      back.debt_cents === back.card_fee_cents,
    JSON.stringify(back),
  );
  const held = (await must("lee", "GET", "/me/leader/payouts")).balanceCents;
  check(
    "the kept share waits in the leader's balance",
    held - before === sent.transfer_cents,
    `${before} -> ${held}`,
  );
  await job("0 9 * * *");
  const after = await must("lee", "GET", "/me/leader/payouts");
  check(
    "the daily job asks Stripe to pay it out to their bank",
    after.payouts.some((p) => p.amountCents === held),
    JSON.stringify(after),
  );
}
