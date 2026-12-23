// The writers' scenario of stripe-sandbox-run.mjs: a month's membership, support and the finished ebook, each paid on Stripe's own page
// and given back. The writer is the house account, so no money is sent on to a connected account: a writer's payout needs Connect.
export async function writers({
  must,
  person,
  api,
  pay,
  eventsUntil,
  check,
  orderOf,
  sql,
  d1,
  sweep,
  emailOf,
  run,
}) {
  await person("house");
  await person("wes");
  d1(
    `INSERT OR IGNORE INTO leader_accounts (user_id,stripe_account_id,status,payouts_enabled,currency,created_at,updated_at) SELECT id,'acct_local_house','enabled',1,'usd',0,0 FROM user WHERE email='${emailOf("house")}';`,
  );
  const { page } = await must("house", "PUT", "/writers/me", {
    about: "Sea stories.",
    adultsOnly: false,
    isOpen: true,
    price: { cents: 500 },
  });
  const made = await must("house", "POST", "/releases", {
    title: `Salt ${run}`,
    author: "House",
    language: "en",
    aiAllowed: false,
    rights: { basis: "own_work", statement: "I wrote it." },
  });
  const book = made.release.book;
  const ids = [];
  for (let i = 1; i <= 2; i++) {
    const { chapter } = await must("house", "POST", `/releases/${book.id}/chapters`, {
      title: `Chapter ${i}`,
      format: "markdown",
      content: `Words of chapter ${i}.`,
      status: "ready",
    });
    ids.push(chapter.id);
  }
  await must("house", "PATCH", `/releases/${book.id}`, { notInSelect: true });
  await must("house", "PUT", `/releases/${book.id}/page`, {
    freeChapters: 1,
    freeAfterDays: null,
    priceCents: 499,
    chapters: ids.map((chapterId) => ({ chapterId, opensAt: Date.now() - 1000 })),
  });

  const member = await must("wes", "POST", `/reads/${page.id}/checkout`, {});
  await pay(member.url);
  await eventsUntil("checkout.session.completed");
  await eventsUntil("invoice.paid");
  check(
    "a membership's first month is paid",
    (await orderOf("wes", member.orderId)).status === "paid",
  );
  const [seat] = sql(
    `select status from club_members where club_id='${page.id}' and user_id=(select id from user where email='${emailOf("wes")}')`,
  );
  check("paying makes the reader a member", seat?.status === "active", seat?.status);

  const give = await must("wes", "POST", `/reads/${page.id}/give`, { amountCents: 500 });
  await pay(give.url);
  await eventsUntil("checkout.session.completed");
  check("a support payment is paid", (await orderOf("wes", give.orderId)).status === "paid");
  await sweep();
  const [cut] = sql(
    `select card_fee_cents, fee_cents, transfer_cents from order_payments where order_id='${give.orderId}'`,
  );
  check("the job reads Stripe's card fee on support", cut?.card_fee_cents > 0, JSON.stringify(cut));
  await must("house", "POST", `/orders/${give.orderId}/refund`);
  await eventsUntil("charge.refunded");
  check(
    "the writer's refund of support goes back",
    (await orderOf("wes", give.orderId)).status === "refunded",
  );

  const ebook = await must("wes", "POST", `/releases/${book.id}/checkout`);
  await pay(ebook.url);
  await eventsUntil("checkout.session.completed");
  check("the ebook is paid", (await orderOf("wes", ebook.orderId)).status === "paid");
  check(
    "the buyer downloads it",
    (await api("wes", "GET", `/releases/${book.id}/epub`)).status === 200,
  );
  await must("wes", "POST", `/orders/${ebook.orderId}/refund`);
  await eventsUntil("charge.refunded");
  const back = await orderOf("wes", ebook.orderId);
  check(
    "the ebook's money goes back in full",
    back.status === "refunded" && back.refundedCents === 499,
    JSON.stringify(back),
  );
}
