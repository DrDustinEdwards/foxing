import { createMiddleware } from "hono/factory";
import type { ApiDeps, Env } from "../types";
import { connectionKey, openConnection } from "./connection";

export const sessionMw = (deps: ApiDeps) =>
  createMiddleware<Env>(async (c, next) => {
    const key = connectionKey(c);
    if (key) await openConnection(c, key);
    else c.set("session", await deps.resolveSession(c.req.raw, c.env));
    await next();
  });
