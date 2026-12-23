// A leader's payouts: Stripe's own form and page hold the bank and tax details; Foxing shows the state and the totals.
import { Hono } from "hono";
import { z } from "zod";
import { leaderDomain } from "@foxing/core";
import { queryText, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";
import { money, origin } from "./billing";

export const leaderRoutes = new Hono<Env>();

leaderRoutes.get("/me/leader", async (c) =>
  c.json({ account: await leaderDomain.getLeaderAccount(money(c), requireSession(c).id) }),
);

leaderRoutes.post("/me/leader/onboarding", rateLimit("write"), async (c) => {
  const session = requireSession(c);
  const profile = c.get("profile");
  const leader = {
    userId: session.id,
    email: session.email,
    name: profile?.displayName ?? profile?.username ?? session.email,
  };
  return c.json({ url: await leaderDomain.startOnboarding(money(c), leader, origin(c)) });
});

leaderRoutes.post("/me/leader/dashboard", rateLimit("write"), async (c) =>
  c.json({ url: await leaderDomain.openDashboard(money(c), requireSession(c).id, origin(c)) }),
);

leaderRoutes.get("/me/leader/payouts", async (c) =>
  c.json(
    await leaderDomain.getPayouts(
      money(c),
      requireSession(c).id,
      // Stripe's own payout id, sent back to it.
      z
        .string()
        .regex(/^po_\w{1,100}$/)
        .optional()
        .parse(c.req.query("cursor")) ?? null,
    ),
  ),
);

leaderRoutes.get("/reads/:id/earnings", async (c) =>
  c.json(
    await leaderDomain.getReadEarnings(
      money(c),
      requireSession(c).id,
      c.req.param("id"),
      queryText(c, "cursor") ?? null,
    ),
  ),
);
