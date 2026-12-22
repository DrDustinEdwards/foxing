// A book's forum: its open talk page (core domain/book-forum.ts). Its threads and posts are written and read through the read routes
// with the forum's id (read-talk.ts), so these two only find the forum and a chapter's thread.
import { adminEmails } from "@dustinedwards/site-runtime/access";
import { bookForum } from "@foxing/core";
import { Hono } from "hono";
import { requireSession } from "../http";
import type { Env } from "../types";
import { bookOf } from "./chapters";

export const bookForumRoutes = new Hono<Env>();

bookForumRoutes.get("/books/:id/forum", async (c) => {
  const session = requireSession(c);
  return c.json(
    await bookForum.forumPage(
      c.get("db"),
      c.env.MEDIA,
      session.id,
      await bookOf(c),
      adminEmails(c.env),
      c.req.query("q")?.trim().slice(0, 120) || undefined,
    ),
  );
});

bookForumRoutes.get("/books/:id/forum/chapters/:chapterId", async (c) => {
  const session = requireSession(c);
  return c.json(
    await bookForum.forumChapter(
      c.get("db"),
      session.id,
      await bookOf(c),
      adminEmails(c.env),
      c.req.param("chapterId"),
      c.req.query("cursor") || undefined,
    ),
  );
});
