// Carrel's way in for a release's chapters: POST /api/carrel/v1/releases/:id/chapters, the same body as the session route
// (a typed chapter as JSON, or a Word file as the raw body with title, status and chapterId in the query), ending in the same
// core function, putReleaseChapter, as the site owner's account (ADMIN_EMAIL). site-api serves a fixed set of routes and
// refuses the rest, so this is a step of its own ahead of it. Its guards are site-api's, in site-api's order and counted on
// the same budget: key check, rate limit (carrel:site-key, or carrel:ip:<address> without the key), key refusal, route.
// site-api does not export its refusal writer or its log, so `fail` and `refused` here follow them (server/http.js, log.js).
// A write sent with ?changeId= is safe to resend: it is claimed in site-api's own replay store (site_api_writes), and a
// resend gets the first answer back, so a new chapter is never added twice.
import { ChangeId, insidePrefix, MIN_KEY_LENGTH } from "@dustinedwards/site-api";
import { d1SiteApiStore } from "@dustinedwards/site-api/store";
import { readCappedBytes, readJsonWith } from "@dustinedwards/site-runtime/body";
import { safeEqual } from "@dustinedwards/site-runtime/compare";
import { sha256Hex } from "@dustinedwards/site-runtime/encoding";
import { clientIp, jsonResponse } from "@dustinedwards/site-runtime/http";
import { errorMessage, logEvent, OWASP_EVENTS } from "@dustinedwards/site-runtime/log";
import { limit } from "@dustinedwards/site-runtime/rate-limit";
import type { GatewayStep } from "@dustinedwards/site-runtime/worker";
import {
  createDb,
  DOCX_MAX_BYTES,
  putReleaseChapterInput,
  putReleaseChapterQuery,
  type PutReleaseChapter,
  releasesDomain,
  schema,
} from "@foxing/core";
import { sql } from "drizzle-orm";
import { ZodError } from "zod";

const ROUTE = /^\/api\/carrel\/v1\/releases\/([^/]+)\/chapters$/;
const CARREL_LIMIT = [{ limit: 120, windowSeconds: 60 }];
/** A typed chapter with its pictures inside it, as the session route allows. */
const JSON_MAX_BYTES = 6 * 1024 * 1024;
/** How long a claim on a change id may run before a resend takes it over (site-api's own figure). */
const STALE_CLAIM_MS = 2 * 60 * 1000;

const HEADERS = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };

function fail(status: number, error: string, message: string): Response {
  return jsonResponse({ error, message, status, detail: message }, status, {
    ...HEADERS,
    "content-type": "application/problem+json; charset=utf-8",
  });
}

function refused(reason: string, extra: Record<string, unknown> = {}) {
  const event =
    reason === "rate-limited"
      ? OWASP_EVENTS.rateLimitExceeded
      : reason === "wrong-key" || reason === "no-key"
        ? OWASP_EVENTS.authorizationFailure
        : "site_api_refused";
  logEvent(event, { siteApi: "refused", reason, ...extra }, { level: "warn" });
}

function bearer(request: Request): string | null {
  return request.headers.get("authorization")?.match(/^Bearer[ ]+(\S+)\s*$/i)?.[1] ?? null;
}

/** The chapter a request carries, read from bytes already capped. */
async function chapterInput(
  request: Request,
  url: URL,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<PutReleaseChapter> {
  if (/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) {
    const { format, content, ...fields } = await readJsonWith(
      new Request(request.url, { method: "POST", headers: request.headers, body: bytes }),
      putReleaseChapterInput,
      { max: JSON_MAX_BYTES },
    );
    return { ...fields, source: { format, content } };
  }
  const query = Object.fromEntries(
    ["chapterId", "title", "status"].flatMap((k) =>
      url.searchParams.has(k) ? [[k, url.searchParams.get(k)]] : [],
    ),
  );
  const fields = putReleaseChapterQuery.parse(query);
  return {
    ...fields,
    source: { format: "docx", bytes: bytes.buffer },
  };
}

function failure(error: unknown): Response {
  if (error instanceof ZodError)
    return fail(422, "validation", "The chapter's fields are not valid.");
  const known = error as { status?: unknown; code?: unknown; message?: unknown };
  if (typeof known?.status === "number" && typeof known.code === "string")
    return fail(known.status, known.code, String(known.message ?? ""));
  logEvent("site_api_release_chapter_failed", { error: errorMessage(error) }, { level: "error" });
  return fail(500, "internal", "The chapter could not be saved.");
}

export const carrelReleaseStep: GatewayStep<Env> = async (request, env) => {
  const url = new URL(request.url);
  const match = request.method === "POST" && insidePrefix(url.pathname) && ROUTE.exec(url.pathname);
  if (!match) return undefined;

  const expected = env.CARREL_SITE_KEY?.trim() ?? "";
  const presented = bearer(request);
  const holdsKey =
    expected.length >= MIN_KEY_LENGTH &&
    presented !== null &&
    (await safeEqual(presented, expected));
  const verdict = await limit(
    env.RATE_LIMITER,
    `carrel:${holdsKey ? "site-key" : `ip:${clientIp(request)}`}`,
    CARREL_LIMIT,
    { onUnavailable: "refuse" },
  );
  if (verdict.status === "limited") {
    refused("rate-limited");
    return fail(429, "rate-limited", "Too many requests.");
  }
  if (verdict.status === "unavailable") {
    refused("limiter-failed", { error: verdict.detail });
    return fail(503, "unavailable", "The site API is unavailable.");
  }
  if (expected.length < MIN_KEY_LENGTH) {
    refused("not-configured");
    return fail(503, "not-configured", "The site API is not configured.");
  }
  if (!holdsKey) {
    refused(presented ? "wrong-key" : "no-key");
    return fail(401, "unauthorized", "Unauthorized.");
  }

  let bookId: string;
  try {
    bookId = decodeURIComponent(match[1]);
  } catch {
    return fail(404, "not-found", "No such route.");
  }
  if (!env.MEDIA) return fail(503, "unavailable", "Releases are not set up.");
  const db = createDb(env.DB);
  const ownerEmail = env.ADMIN_EMAIL?.trim().toLowerCase() ?? "";
  const [owner] = ownerEmail
    ? await db
        .select({ id: schema.user.id })
        .from(schema.user)
        .where(sql`lower(${schema.user.email}) = ${ownerEmail}`)
        .limit(1)
    : [];
  if (!owner) return fail(503, "unavailable", "The site owner has no Foxing account yet.");

  const json = /^application\/json\b/i.test(request.headers.get("content-type") ?? "");
  const read = await readCappedBytes(request, json ? JSON_MAX_BYTES : DOCX_MAX_BYTES);
  if (read === null) return fail(413, "too-large", "The body is too large.");
  const bytes = new Uint8Array(read); // a copy on a plain buffer, which a Request body and the Word reader both take

  // A resend under the same change id gets the first answer; the same id on a different request is refused.
  const changeId = url.searchParams.get("changeId");
  const replay = changeId !== null && ChangeId.safeParse(changeId).success;
  const store = d1SiteApiStore(env.DB);
  const at = new Date().toISOString();
  if (replay) {
    const route = `POST ${url.pathname.slice("/api/carrel/v1".length)}`;
    const search = new TextEncoder().encode(`${url.search}\n`);
    const whole = new Uint8Array(search.byteLength + bytes.byteLength);
    whole.set(search);
    whole.set(bytes, search.byteLength);
    const requestHash = await sha256Hex(whole);
    let held;
    try {
      held = await store.claimWrite(changeId, {
        route,
        requestHash,
        at,
        staleBefore: new Date(Date.now() - STALE_CLAIM_MS).toISOString(),
      });
    } catch (error) {
      logEvent("site_api_replay-store-failed", { error: errorMessage(error) });
      return fail(503, "unavailable", "The site API is unavailable.");
    }
    if (held) {
      if (held.route !== route || held.requestHash !== requestHash)
        return fail(422, "refused", "This change id was already used for a different request.");
      if (held.state === "running" || held.status === null)
        return fail(
          409,
          "in-progress",
          "A write under this change id is still running. Send it again once it has answered.",
        );
      const ok = held.status >= 200 && held.status < 300;
      return new Response(held.response, {
        status: held.status,
        headers: {
          ...HEADERS,
          "content-type": `application/${ok ? "json" : "problem+json"}; charset=utf-8`,
          "idempotent-replayed": "true",
        },
      });
    }
  }

  let response: Response;
  try {
    const chapter = await releasesDomain.putReleaseChapter(
      db,
      env.MEDIA,
      owner.id,
      bookId,
      await chapterInput(request, url, bytes),
    );
    logEvent("site_api_release_chapter", {
      bookId,
      chapterId: chapter.id,
      contentVersion: chapter.contentVersion,
      changeId,
    });
    response = jsonResponse({ chapter }, 200, HEADERS);
  } catch (error) {
    response = failure(error);
  }
  if (replay) {
    // As site-api keeps them: an answer the same request would get again is stored, anything else frees the id.
    const kept = response.ok || response.status === 409 || response.status === 422;
    try {
      if (kept)
        await store.finishWrite(changeId, at, {
          status: response.status,
          response: await response.clone().text(),
        });
      else await store.releaseWrite(changeId, at);
    } catch (error) {
      logEvent("site_api_replay-store-failed", { changeId, error: errorMessage(error) });
    }
  }
  return response;
};
