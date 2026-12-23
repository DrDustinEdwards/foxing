import { applyHeaderSet } from "@dustinedwards/site-runtime/headers";
import { video } from "@foxing/core";
import { Hono } from "hono";
import { errorHandler } from "./error";
import { adminAccessMw } from "./middleware/admin-access";
import { billingDepsMw } from "./middleware/billing-deps";
import { companionDepsMw } from "./middleware/companion-deps";
import { contextMw } from "./middleware/context";
import { hubDepsMw } from "./middleware/hub-deps";
import { operatorMw } from "./middleware/operator";
import { profileMw } from "./middleware/profile";
import { sessionMw } from "./middleware/session";
import { accountRoutes } from "./routes/account";
import { adminRoutes } from "./routes/admin";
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
import { companionOpsRoutes } from "./routes/companion-ops";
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
import type { ApiDeps, Env } from "./types";

/** What an API answer gets when its route names no Cache-Control: the reader's own, never stored. */
const PRIVATE_BY_DEFAULT = { "Cache-Control": "private, no-store" } as const;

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
  app.use("/ops/*", adminAccessMw(deps));
  app.use("*", profileMw);
  app.use("*", companionDepsMw(deps));
  app.use("*", billingDepsMw(deps));
  app.use("*", hubDepsMw(deps.resolveHub));
  app.use("*", async (c, next) => {
    c.set("rooms", (deps.resolveRooms ?? video.roomClient)(c.env));
    await next();
  });
  // The account routes' ties to Better Auth (the Worker's deleteUser and isFresh).
  app.use("*", async (c, next) => {
    c.set("deleteUser", deps.deleteUser);
    c.set("isFresh", deps.isFresh);
    await next();
  });

  app.route("/", catalogRoutes);
  app.route("/", chapterRoutes);
  app.route("/", bookForumRoutes);
  app.route("/", profileRoutes);
  app.route("/", libraryRoutes);
  app.route("/", uploadRoutes);
  app.route("/", releaseRoutes);
  app.route("/", writerRoutes);
  app.route("/", annotationRoutes);
  app.route("/", accountRoutes);
  app.route("/", companionRoutes);
  app.route("/", companionOpsRoutes);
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

  return app;
}

export { errors, AppError } from "./error";
export { readBilling } from "./routes/reads";
export { rateLimit } from "./middleware/rate-limit";
export { chapterInput } from "./routes/releases";
export type { ApiDeps, Bindings, ClubLiveHub, Env, SessionUser, Variables } from "./types";
