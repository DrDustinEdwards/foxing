import { adminRepo } from "@foxing/core";
import type { Context } from "hono";
import { errors } from "../error";
import { requireSession } from "../http";
import type { Env, SessionUser } from "../types";

// Session + admin list gate; also keeps a suspended admin out of the reads (profileMw blocks their writes).
export function requireAdmin(c: Context<Env>): SessionUser {
  const session = requireSession(c);
  const profile = c.get("profile");
  if (!profile?.isAdmin) throw errors.forbidden("Admin only.");
  if (profile.isSuspended) throw errors.forbidden("Account suspended.");
  return session;
}

/** The reader an admin is about to suspend or delete: never themselves and never another admin, or one could lock the other out. */
export async function requireNotAdmin(c: Context<Env>, admin: SessionUser, id: string) {
  if (id === admin.id) throw errors.forbidden("You cannot do this to your own account from here.");
  const target = await adminRepo.getUserDetail(c.get("db"), id, c.env);
  if (!target) throw errors.notFound("No user with that id.");
  if (target.isAdmin) throw errors.forbidden("You cannot do this to an admin's account from here.");
}

// Record every admin write, after the mutation commits, so the log shows applied changes only.
export async function audit(c: Context<Env>, action: string, params: Record<string, unknown>) {
  await adminRepo.writeAuditLog(c.get("db"), {
    action,
    params: c.get("viaOperator") ? { ...params, via: "operator" } : params,
    actor: c.get("session")?.id ?? null,
    sourceIp: c.req.header("CF-Connecting-IP") ?? null,
  });
}
