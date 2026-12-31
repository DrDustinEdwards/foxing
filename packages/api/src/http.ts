import { readCapped, readJsonWith } from "@dustinedwards/site-runtime/body";
import type { Context } from "hono";
import { z } from "zod";
import { errors } from "./error";
import type { Env, SessionUser } from "./types";

export function requireSession(c: Context<Env>): SessionUser {
  const session = c.get("session");
  if (!session) throw errors.unauthorized();
  return session;
}

/** Taking an account's data out, handing out a key to it, and deleting it need a sign-in from the last 10 minutes. */
export async function requireFresh(c: Context<Env>, what: string): Promise<void> {
  if (!(await c.get("isFresh")(c.req.raw, c.env))) throw errors.notFresh(what);
}

const NOT_YET = {
  money: "Payments between readers are not open on Foxing yet.",
  writers: "Writers' pages are not open on Foxing yet.",
};

/**
 * Starting something readers cannot use yet answers 404, as its page does. `begun` is what was started before it closed, which can
 * still be changed. Reading, ending, refunding, and Stripe's events never ask.
 */
export function requireOpen(c: Context<Env>, what: keyof typeof NOT_YET, begun: unknown = false) {
  if (!c.get("open")[what] && !begun) throw errors.notFound(NOT_YET[what]);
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
const WEBHOOK_BODY_MAX_BYTES = 1024 * 1024;

/** A payment provider's event as text, read to its limit as it arrives; 413 over it. Its signature, not a cookie, is what it carries. */
export async function readWebhook(c: Context<Env>): Promise<string> {
  const text = await readCapped(c.req.raw, WEBHOOK_BODY_MAX_BYTES);
  if (text === null) throw errors.tooLarge();
  return text;
}

/** One value of the query string, refused over `max` characters; undefined when it is empty or not there. */
export const queryText = (c: Context<Env>, name: string, max = 200): string | undefined =>
  z.string().max(max).optional().parse(c.req.query(name)) || undefined;

/** Whether the caller already holds this version: If-None-Match may list several tags, each strong or weak. */
export const hasVersion = (c: Context<Env>, etag: string): boolean =>
  (c.req.header("If-None-Match") ?? "")
    .split(",")
    .some((tag) => tag.trim().replace(/^W\//, "") === etag);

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
export async function readUpload(c: Context<Env>, max: number): Promise<ArrayBuffer> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for await (const chunk of c.req.raw.body ?? []) {
    size += chunk.byteLength;
    if (size > max) throw errors.tooLarge();
    chunks.push(chunk);
  }
  return new Blob(chunks).arrayBuffer();
}
