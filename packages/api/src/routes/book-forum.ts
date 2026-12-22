// A book's forum: its open talk page (core domain/book-forum.ts). Its threads and posts are written and read through the read routes
// with the forum's id (read-talk.ts), so these two only find the forum and a chapter's thread.
import { adminEmails } from "@dustinedwards/site-runtime/access";
import { bookForum, catalogRepo } from "@foxing/core";
import type { Context } from "hono";
import { Hono } from "hono";
import { errors } from "../error";
import { requireSession } from "../http";
import type { Env } from "../types";

export const bookForumRoutes = new Hono<Env>();

async function bookOf(c: Context<Env>) {
  const book = await catalogRepo.getBookByIdOrSlug(c.get("db"), c.req.param("id") ?? "");
  if (!book) throw errors.notFound("Book not found.");
  return book;
}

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
