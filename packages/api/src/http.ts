import { readCapped, readJsonWith, requireJson } from "@dustinedwards/site-runtime/body";
import type { Context } from "hono";
import type { z } from "zod";
import { errors } from "./error";
import type { Env, SessionUser } from "./types";

export function requireSession(c: Context<Env>): SessionUser {
  const session = c.get("session");
  if (!session) throw errors.unauthorized();
  return session;
}

export function actorOf(c: Context<Env>) {
  const session = requireSession(c);
  return {
    session,
    actor: {
      userId: session.id,
      timezone: c.get("profile")?.timezone,
      screen: c.get("structuredCompanion"),
    },
  };
}

/** The ceiling for an /api/v1 JSON body: far past a journal post or a 20,000-character review. */
const BODY_MAX_BYTES = 1024 * 1024;

/** A sync push: up to 500 queued writes, each with up to 20,000 characters of text. */
export const SYNC_BODY_MAX_BYTES = 16 * 1024 * 1024;

/** A Stripe webhook event: Stripe's largest (an invoice with many lines) is well under this. */
export const WEBHOOK_BODY_MAX_BYTES = 1024 * 1024;

/**
 * The request body as text, read to `max` as it arrives (site-runtime ./body); 413 over it. A session's body is JSON, so
 * one of any other type is a 415 (requireJson): a form or text/plain post is one any page can send with the session
 * cookie and no preflight. An empty body (DELETE /account with no choices) needs no type, and a signed webhook passes
 * `anyType`, since its signature, not a cookie, is what it carries.
 */
export async function readBody(
  c: Context<Env>,
  max = BODY_MAX_BYTES,
  anyType = false,
): Promise<string> {
  const text = await readCapped(c.req.raw, max);
  if (text === null) throw errors.tooLarge();
  if (!anyType && text !== "" && requireJson(c.req.raw)) throw errors.unsupportedType();
  return text;
}

export function parseJson<S extends z.ZodTypeAny>(
  c: Context<Env>,
  schema: S,
  max = BODY_MAX_BYTES,
): Promise<z.infer<S>> {
  return readJsonWith(c.req.raw, schema, { max });
}

export function parseOptionalJson<S extends z.ZodTypeAny>(
  c: Context<Env>,
  schema: S,
): Promise<z.infer<S>> {
  return readJsonWith(c.req.raw, schema, { max: BODY_MAX_BYTES, empty: {} });
}

/** A file sent as the raw request body, read to `max` as it arrives: a missing or false Content-Length cannot get past it. 413 over it. */
export async function readFile(c: Context<Env>, max: number): Promise<ArrayBuffer> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for await (const chunk of c.req.raw.body ?? []) {
    size += chunk.byteLength;
    if (size > max) throw errors.tooLarge();
    chunks.push(chunk);
  }
  return new Blob(chunks).arrayBuffer();
}
