// Shared plumbing for the Foxing Admin tools: the admin API call wrappers, the confirm step and the paging schemas. The result shapes,
// the confirm token, offset paging, the tool types and the shared schemas are site-runtime's ./admin-mcp-kit.
import type { AuditEnv } from "@dustinedwards/site-runtime/audit-log";
import {
  adminConfirm,
  adminSchemas,
  confirmLine,
  encodeOffsetCursor,
  STALE_CONFIRM,
  toolResults,
  type ApiCallResult,
  type ToolDefinition as KitToolDefinition,
  type ToolOutput,
} from "@dustinedwards/site-runtime/admin-mcp-kit";
import { z } from "zod";

import { ApiLegError, callAdmin, type ApiEnv } from "./api-client";

export type ToolEnv = Partial<ApiEnv> & Partial<AuditEnv> & { ADMIN_EMAIL?: string };

export type ToolDefinition = KitToolDefinition<ToolEnv>;

/** Reader-written text (names, bios, club names) goes through site-runtime's outsideResult, inside <data> delimiters. */
export const READER_DATA = "foxing-reader-data";

const results = toolResults();
export const { ok, said, inputError } = results;
export const refusal = (result: ApiCallResult) => results.refusal(result, "The Foxing admin API");
const wrapperFailure = (cause: unknown) => results.wrapperFailure(cause, "the Foxing admin API");
const { confirmationFor, isConfirmed } = adminConfirm({
  label: "foxing-admin-mcp confirm v2",
  prefix: "foxing-mcp-confirm:",
});

export const { record, confirmSchema, confirmationFields, cursorSchema } = adminSchemas(z);

export async function guarded(body: () => Promise<ToolOutput>): Promise<ToolOutput> {
  try {
    return await body();
  } catch (cause) {
    return wrapperFailure(cause);
  }
}

export function single(
  env: ToolEnv,
  method: "GET" | "POST" | "PATCH",
  path: string,
  options: Parameters<typeof callAdmin>[3] = {},
  outside: string | null = null,
): Promise<ToolOutput> {
  return guarded(async () => {
    const result = await callAdmin(env, method, path, options);
    if (!result.ok) return refusal(result);
    return ok((result.data ?? {}) as Record<string, unknown>, outside);
  });
}

export function apiPageResult(
  env: ToolEnv,
  path: string,
  query: Record<string, string | number | undefined>,
  outside: string | null,
  signal?: AbortSignal,
) {
  return guarded(async () => {
    const result = await callAdmin(env, "GET", path, { signal, query });
    if (!result.ok) return refusal(result);
    const { next_offset: next, ...rest } = (result.data ?? {}) as Record<string, unknown>;
    return ok(
      { ...rest, next_cursor: typeof next === "number" ? encodeOffsetCursor(next) : null },
      outside,
    );
  });
}

/** Without `confirm` nothing is sent: the answer is a preview and a token for exactly these arguments. */
export async function confirmed(
  env: ToolEnv,
  tool: string,
  args: Record<string, unknown>,
  preview: Record<string, unknown>,
  run: () => Promise<ToolOutput>,
): Promise<ToolOutput> {
  if (typeof args.confirm === "string") {
    if (await isConfirmed(env, tool, args, args.confirm)) return run();
    return inputError(STALE_CONFIRM);
  }
  const issued = await confirmationFor(env, tool, args);
  if (!issued)
    return wrapperFailure(new ApiLegError("ADMIN_OPERATOR_TOKEN is unset", "unconfigured"));
  const pending = {
    confirmation_required: true,
    confirm: issued.token,
    expires_at: issued.expiresAt,
    preview,
  };
  return said(pending, confirmLine(tool));
}

/** Applies field edits with a PATCH, then a second POST (publish or staff pick); a refused second step is prefixed with `partial` when the edits stood. */
export async function patchThenPost(
  env: ToolEnv,
  signal: AbortSignal | undefined,
  patch: { path: string; fields: Record<string, unknown> },
  post: {
    path: string;
    body: Record<string, unknown> | null;
    key: string;
    value: unknown;
    partial: string;
  },
): Promise<{ applied: Record<string, unknown> } | ToolOutput> {
  const applied: Record<string, unknown> = {};
  if (Object.keys(patch.fields).length > 0) {
    const result = await callAdmin(env, "PATCH", patch.path, { signal, body: patch.fields });
    if (!result.ok) return refusal(result);
    applied.fields = Object.keys(patch.fields);
  }
  if (post.body) {
    const result = await callAdmin(env, "POST", post.path, { signal, body: post.body });
    if (!result.ok) {
      const out = refusal(result);
      if (applied.fields) out.content[0].text = `${post.partial}\n${out.content[0].text}`;
      return out;
    }
    applied[post.key] = post.value;
  }
  return { applied };
}

export const idSchema = (what: string) => z.string().min(1).max(100).describe(`The ${what}'s id.`);

export const querySchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .optional()
  .describe("Optional. Text to search for. Omit to list newest first.");

export const limitSchema = z
  .number()
  .int()
  .min(1)
  .max(50)
  .optional()
  .describe("Optional. How many records to return, 1 to 50. Defaults to 20.");

export const apiPage = z.looseObject({
  items: z.array(record),
  has_more: z.boolean(),
  next_cursor: z.string().nullable(),
});

export const localPage = z.object({
  items: z.array(z.unknown()),
  total: z.number().int(),
  has_more: z.boolean(),
  next_cursor: z.string().nullable(),
});
