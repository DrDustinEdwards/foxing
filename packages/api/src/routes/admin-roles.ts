// Role and permission changes for the admin surface (the rest is admin.ts), mounted beside it in index.ts. The other writer of tier is
// the reader's own orders, from Stripe or a phone store (plusTierStmt), so a later event of theirs sets it again.
import { adminRepo } from "@foxing/core";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import type { AdminChange } from "../admin-confirm";
import { errors } from "../error";
import { parseJson } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";
import { confirmToken, previewOrPerform, requireAdmin, requireNotAdmin } from "./admin-shared";

export const adminRoleRoutes = new Hono<Env>();

async function changeRole(
  c: Context<Env>,
  confirm: string | undefined,
  change: {
    kind: "tier" | "suspend";
    to: AdminChange["to"];
    current: (state: adminRepo.UserRoleState) => AdminChange["from"];
    effect: string;
    auditAction: string;
    set: (id: string, from: AdminChange["from"]) => Promise<boolean>;
  },
) {
  const { kind, to, auditAction } = change;
  const state = await adminRepo.getUserRoleState(c.get("db"), c.req.param("id") as string);
  if (!state) throw errors.notFound("No such user.");
  const { id, username, displayName } = state;
  const from = change.current(state);
  if (!confirm && from === to) throw errors.conflict(`@${username} already has that.`);
  return previewOrPerform(c, confirm, {
    kind,
    from,
    to,
    target: { id, username, displayName },
    summary: `@${username} ${change.effect}`,
    auditAction,
    apply: async (was) => ((await change.set(id, was)) ? { id, from: was, to } : null),
  });
}

adminRoleRoutes.post("/admin/users/:id/suspend", rateLimit("write"), async (c) => {
  const admin = requireAdmin(c);
  const { suspended, confirm } = await parseJson(
    c,
    z.object({ suspended: z.boolean(), confirm: confirmToken }),
  );
  if (suspended) await requireNotAdmin(c, admin, c.req.param("id"));
  return changeRole(c, confirm, {
    kind: "suspend",
    to: suspended,
    current: (s) => s.isSuspended,
    effect: suspended
      ? "is suspended: they can still sign in and read, but every write they send is refused."
      : "is unsuspended and can write again.",
    auditAction: suspended ? "user.suspend" : "user.unsuspend",
    set: (id, from) => adminRepo.setUserSuspended(c.get("db"), id, suspended, from as boolean),
  });
});

adminRoleRoutes.post("/admin/users/:id/tier", rateLimit("write"), async (c) => {
  requireAdmin(c);
  const { tier, confirm } = await parseJson(
    c,
    z.object({ tier: z.enum(["free", "plus"]), confirm: confirmToken }),
  );
  return changeRole(c, confirm, {
    kind: "tier",
    to: tier,
    current: (s) => s.tier,
    effect:
      tier === "plus"
        ? "moves to Plus and gets the AI companion. Nothing they pay for changes, and a later Stripe, App Store, or Google Play event can set the tier again."
        : "moves to Free and loses the AI companion. Nothing they pay for changes, and a later Stripe, App Store, or Google Play event can set the tier again.",
    auditAction: "user.tier",
    set: (id, from) => adminRepo.setUserTier(c.get("db"), id, tier, from as string),
  });
});
