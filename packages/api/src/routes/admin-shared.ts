import { logEvent } from "@dustinedwards/site-runtime/log";
import { adminRepo } from "@foxing/core";
import type { Context } from "hono";
import { z } from "zod";
import {
  type AdminChange,
  CONFIRM_TOKEN_PATTERN,
  mintConfirmation,
  redeemConfirmation,
} from "../admin-confirm";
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
  return target;
}

/**
 * Record every admin write, after the mutation commits, so the log shows applied changes only. Answers what to add to the response:
 * nothing, or `audited: false` when the row could not be written. A change already made is never reported as failed, or it is sent again.
 */
export async function audit(
  c: Context<Env>,
  action: string,
  params: Record<string, unknown>,
): Promise<{ audited?: false }> {
  try {
    await adminRepo.writeAuditLog(c.get("db"), {
      action,
      params: c.get("viaOperator") ? { ...params, via: "operator" } : params,
      actor: c.get("session")?.id ?? null,
      sourceIp: c.req.header("CF-Connecting-IP") ?? null,
    });
    return {};
  } catch (err) {
    logEvent("admin_audit_unwritten", { action, error: err }, { level: "error" });
    return { audited: false };
  }
}

export const confirmToken = z.string().regex(CONFIRM_TOKEN_PATTERN).optional();

/**
 * Every admin action that cannot be taken back, or changes what a reader may do, is preview then perform: without `confirm` nothing
 * changes, and the answer is what would happen plus a single-use token bound to that change (admin-confirm.ts). The second request acts
 * only while the target still holds the previewed state, and is recorded under the actor.
 */
export async function previewOrPerform(
  c: Context<Env>,
  confirm: string | undefined,
  {
    target,
    summary,
    auditAction,
    apply,
    ...change
  }: Pick<AdminChange, "kind" | "from" | "to"> & {
    target: { id: string } & Record<string, unknown>;
    summary: string;
    auditAction: string;
    /** Does it and answers what the audit log keeps, or null when the target changed after the preview. */
    apply: (from: AdminChange["from"]) => Promise<Record<string, unknown> | null>;
  },
) {
  const claims = { ...change, actor: requireAdmin(c).id, target: target.id };
  if (!confirm)
    return c.json({
      preview: { target, ...change, summary },
      confirm: await mintConfirmation(c.env.BETTER_AUTH_SECRET, claims),
    });
  const { from } = await redeemConfirmation(c.env.BETTER_AUTH_SECRET, c.env.APP_KV, confirm, {
    actor: claims.actor,
    target: claims.target,
    kind: claims.kind,
    to: claims.to,
  });
  const done = await apply(from);
  if (!done) throw errors.conflict("This changed after the preview. Preview it again.");
  return c.json({ ok: true, ...done, ...(await audit(c, auditAction, done)) });
}

/** An edit that names no field changes nothing, so it is refused, not reported as saved. */
export const somethingIn = <S extends z.ZodType<object>>(schema: S) =>
  schema.refine((patch) => Object.values(patch).some((v) => v !== undefined), "Nothing to change.");

export function found(changed: boolean) {
  if (!changed) throw errors.notFound("Nothing with that id.");
}
