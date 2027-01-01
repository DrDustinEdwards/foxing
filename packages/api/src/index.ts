import { applyHeaderSet } from "@dustinedwards/site-runtime/headers";
import { video } from "@foxing/core";
import { Hono } from "hono";
import { errorHandler, errors } from "./error";
import { adminAccessMw } from "./middleware/admin-access";
import { contextMw } from "./middleware/context";
import { operatorMw } from "./middleware/operator";
import { profileMw } from "./middleware/profile";
import { sessionMw } from "./middleware/session";
import { accountRoutes } from "./routes/account";
import { adminRoutes } from "./routes/admin";
import { adminNoticeRoutes } from "./routes/admin-notices";
import { adminRoleRoutes } from "./routes/admin-roles";
import { annotationRoutes } from "./routes/annotations";
import { billingRoutes } from "./routes/billing";
import { bookClubRoutes } from "./routes/book-clubs";
import { messageRoutes } from "./routes/messages";
import { catalogRoutes } from "./routes/catalog";
import { bookForumRoutes } from "./routes/book-forum";
import { chapterRoutes } from "./routes/chapters";
import { readTalkRoutes } from "./routes/read-talk";
import { readRoutes } from "./routes/reads";
import { companionRoutes } from "./routes/companion";
import { connectionRoutes } from "./routes/connections";
import { diaryRoutes } from "./routes/diary";
import { dictionaryRoutes } from "./routes/dictionary";
import { leaderRoutes } from "./routes/leader";
import { libraryRoutes } from "./routes/library";
import { profileRoutes } from "./routes/profiles";
import { pushRoutes } from "./routes/push";
import { reactionRoutes } from "./routes/reactions";
import { releaseRoutes } from "./routes/releases";
import { shopRoutes } from "./routes/shop";
import { socialRoutes } from "./routes/social";
import { syncRoutes } from "./routes/sync";
import { uploadRoutes } from "./routes/uploads";
import { videoRoomRoutes } from "./routes/video-rooms";
import { webhookRoutes } from "./routes/webhooks";
import { writerRoutes } from "./routes/writers";
import type { ApiDeps, ClubLiveHub, Env } from "./types";

/** What an API answer gets when its route names no Cache-Control: the reader's own, never stored. */
const PRIVATE_BY_DEFAULT = { "Cache-Control": "private, no-store" } as const;

/** Without a live layer: nothing is sent, and a socket is refused. */
const noopHub: ClubLiveHub = {
  async broadcast() {},
  async connect() {
    return new Response("Live layer unavailable.", { status: 503 });
  },
};

export function createApi(deps: ApiDeps) {
  const app = new Hono<Env>();

  app.onError(errorHandler);

  // An answer is the reader's own unless its route says it is public (the
  // catalog's EDGE_CACHE), so by default none is stored: the account export
  // and /me among them, errors included. applyHeaderSet passes a club's live
  // socket (the ClubRoom's 101, whose headers cannot be changed) through as it is.
  app.use("*", async (c, next) => {
    await next();
    c.res = applyHeaderSet(c.res, PRIVATE_BY_DEFAULT, { overwrite: false });
  });

  // Pipeline: request id + db, session, profile; rate limit and zod validate per route. The operator bearer sits between session and profile,
  // only on /admin/*, so its actor gets the same profile checks as a cookie session.
  app.use("*", contextMw);
  app.use("*", sessionMw(deps));
  app.use("/admin/*", operatorMw);
  app.use("/admin/*", adminAccessMw(deps));
  app.use("*", profileMw);
  app.use("*", async (c, next) => {
    c.set("streamCompanion", deps.resolveCompanionCaller(c.env));
    c.set("structuredCompanion", deps.resolveStructuredCaller?.(c.env) ?? null);
    c.set("billing", deps.resolveBilling(c.env));
    c.set("hub", deps.resolveHub?.(c.env) ?? noopHub);
    c.set("rooms", (deps.resolveRooms ?? video.roomClient)(c.env));
    c.set("deleteUser", deps.deleteUser);
    c.set("isFresh", deps.isFresh);
    c.set("open", deps.open);
    c.set("drawJournalPost", deps.drawJournalPost);
    await next();
  });

  app.route("/", catalogRoutes);
  app.route("/", chapterRoutes);
  app.route("/", bookForumRoutes);
  app.route("/", profileRoutes);
  app.route("/", libraryRoutes);
  app.route("/", connectionRoutes);
  app.route("/", uploadRoutes);
  app.route("/", releaseRoutes);
  app.route("/", writerRoutes);
  app.route("/", annotationRoutes);
  app.route("/", accountRoutes);
  app.route("/", companionRoutes);
  app.route("/", dictionaryRoutes);
  app.route("/", billingRoutes);
  app.route("/", leaderRoutes);
  app.route("/", webhookRoutes);
  app.route("/", readTalkRoutes);
  app.route("/", videoRoomRoutes);
  app.route("/", readRoutes);
  app.route("/", bookClubRoutes);
  app.route("/", messageRoutes);
  app.route("/", shopRoutes);
  app.route("/", socialRoutes);
  app.route("/", diaryRoutes);
  app.route("/", reactionRoutes);
  app.route("/", syncRoutes);
  app.route("/", pushRoutes);
  app.route("/", adminRoutes);
  app.route("/", adminRoleRoutes);
  app.route("/", adminNoticeRoutes);
  // A path or method the API does not have answers in the API's one shape, not as the site's 404 page.
  app.all("*", () => {
    throw errors.notFound("No such API route.");
  });

  return app;
}

export type { ApiDeps, ClubLiveHub } from "./types";
