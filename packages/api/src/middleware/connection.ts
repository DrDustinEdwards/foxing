// What an assistant a reader connected may do with its key (core domain/connections.ts): their shelves, their place, their stars, and
// their notes, and nothing else. It never deletes, and never reaches messages, clubs, payments, or settings. A route not
// listed here answers 403 to a key, so a new route is closed to it until someone adds it.
import { connectionsDomain } from "@foxing/core";
import type { Context } from "hono";
import { errors } from "../error";
import type { Env } from "../types";

const ID = "[^/]+";
const OPEN = [
  `GET /search(/elsewhere)?`,
  `GET /books/${ID}(/chapters)?`,
  `GET /library(/${ID})?`,
  `PUT /library/${ID}(/progress)?`,
  `POST /library/(import|elsewhere)`,
  `(GET|POST) /annotations`,
  `(GET|POST) /diary`,
  `GET /(goals|stats|streaks/me)`,
  `DELETE /connections/current`,
].map((route) => new RegExp(`^${route}$`));

/** The key a request carries; undefined when it carries none. The admin's bearer is not one. */
export const connectionKey = (c: Context<Env>): string | undefined =>
  /^Bearer (fxc_\S+)$/i.exec(c.req.header("Authorization") ?? "")?.[1];

/** The reader behind a key. It has no email, so no key is ever an admin's. */
export async function openConnection(c: Context<Env>, key: string): Promise<void> {
  const found = await connectionsDomain.connectionOf(c.get("db"), key);
  if (!found)
    throw errors.unauthorized(
      "This connection was turned off. Connect again at foxing.app/connect.",
    );
  const asked = `${c.req.method} ${c.req.path.replace(/^\/api\/v1/, "")}`;
  if (!OPEN.some((route) => route.test(asked)))
    throw errors.forbidden("A connected app cannot do that. Do it on foxing.app.");
  // Letting go of its own key is the one change a look-only connection may make.
  if (!found.canWrite && c.req.method !== "GET" && asked !== "DELETE /connections/current")
    throw errors.forbidden("This connection can only look. Connect again and allow changes.");
  c.set("session", { id: found.userId, email: "" });
  c.set("connectionId", found.id);
}

/** A note or a rating a connected app writes is the reader's alone, whatever it asked for. */
export const forReaderAlone = <T extends object>(c: Context<Env>, input: T): T =>
  c.get("connectionId")
    ? { ...input, visibility: "private", readId: undefined, parentId: undefined, clubId: undefined }
    : input;
