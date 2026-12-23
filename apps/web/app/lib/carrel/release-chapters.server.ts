// Carrel's way in for a release's chapters: POST /api/carrel/v1/releases/:id/chapters, the same body as the session route
// (a typed chapter as JSON, or a Word file as the raw body with title, status and chapterId in the query), ending in the same
// core function, putReleaseChapter, as the site owner's account (ADMIN_EMAIL). It is one of site-api's own-site routes
// (`routes` in site-api.server.ts), so the key, the rate limit, the refusals and the replay of a write sent with ?changeId=
// are site-api's.
import { ChangeId, NotFoundError, RefusedError, type SiteRoute } from "@dustinedwards/site-api";
import { adminEmails } from "@dustinedwards/site-runtime/access";
import { jsonResponse } from "@dustinedwards/site-runtime/http";
import { logEvent } from "@dustinedwards/site-runtime/log";
import {
  bookForum,
  createDb,
  DOCX_MAX_BYTES,
  DomainError,
  putReleaseChapterInput,
  putReleaseChapterQuery,
  type PutReleaseChapter,
  releasesDomain,
} from "@foxing/core";
import type { z } from "zod";

/** The fields a request sent, or a refusal naming each one that is wrong. */
function fields<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const lines = parsed.error.issues.map((i) => `- ${i.path.join(".") || "the body"}: ${i.message}`);
  throw new RefusedError(["The chapter was refused:", ...lines].join("\n"));
}

async function chapterInput(request: Request, url: URL): Promise<PutReleaseChapter> {
  if (/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) {
    const body = await request.json().catch(() => {
      throw new RefusedError("The body is not JSON.");
    });
    const { format, content, ...rest } = fields(putReleaseChapterInput, body);
    return { ...rest, source: { format, content } };
  }
  return {
    ...fields(putReleaseChapterQuery, Object.fromEntries(url.searchParams)),
    source: { format: "docx", bytes: await request.arrayBuffer() },
  };
}

/** A refusal of core's in site-api's words; anything else is a fault, which site-api logs and answers 500. */
function refusal(error: unknown): unknown {
  if (!(error instanceof DomainError)) return error;
  return error.status === 404 ? new NotFoundError(error.message) : new RefusedError(error.message);
}

export function releaseChapterRoute(env: Env): SiteRoute {
  return {
    method: "POST",
    pattern: /^\/releases\/([^/]+)\/chapters$/,
    query: true,
    maxBodyBytes: DOCX_MAX_BYTES,
    run: async ([, bookId], url, request) => {
      const changeId = url.searchParams.get("changeId");
      // site-api runs a write whose change id does not parse with no replay, so a resend would add the chapter twice.
      if (changeId !== null && !ChangeId.safeParse(changeId).success)
        throw new RefusedError("The changeId is not valid.");
      const db = createDb(env.DB);
      const ownerId = await bookForum.houseId(db, adminEmails({ ADMIN_EMAIL: env.ADMIN_EMAIL }));
      if (!ownerId) throw new RefusedError("The site owner has no Foxing account yet.");
      try {
        const chapter = await releasesDomain.putReleaseChapter(
          db,
          env.MEDIA,
          ownerId,
          bookId,
          await chapterInput(request, url),
        );
        logEvent("site_api_release_chapter", {
          bookId,
          chapterId: chapter.id,
          contentVersion: chapter.contentVersion,
          changeId,
        });
        return jsonResponse({ chapter });
      } catch (error) {
        throw refusal(error);
      }
    },
  };
}
