// Catalog endpoints: public, viewer-independent reads (books, authors, search), so
// each answer is cacheable at the edge, but for a book's reader page and recommendations.
import {
  adminRepo,
  catalogRepo,
  covers,
  findElsewhere,
  getRecommendations,
  views,
} from "@foxing/core";
import type { JournalPost } from "@foxing/types";
import { parsePage } from "capsomer/behavior/pagination";
import { Hono } from "hono";
import type { Context } from "hono";
import { errors } from "../error";
import { queryText, requireSession } from "../http";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const catalogRoutes = new Hono<Env>();

const EDGE_CACHE = { "Cache-Control": "public, max-age=30, s-maxage=300" };

function catalogQuery(c: Context<Env>): views.CatalogQuery {
  return {
    subject: queryText(c, "subject"),
    era: queryText(c, "era"),
    length: queryText(c, "length"),
    sort: queryText(c, "sort"),
    page: Math.min(parsePage(c.req.query("page")), 10_000),
  };
}

// Names people and clubs, so no shared cache keeps it: a profile made private is gone from the next answer.
catalogRoutes.get("/search/suggest", rateLimit("suggest"), async (c) =>
  c.json(await views.suggest(c.get("db"), queryText(c, "q") ?? ""), 200, {
    "Cache-Control": "private, max-age=30",
  }),
);

catalogRoutes.get("/discover", async (c) => {
  return c.json(await views.discover(c.get("db")), 200, EDGE_CACHE);
});

catalogRoutes.get("/search", async (c) => {
  const page = await views.search(c.get("db"), queryText(c, "q") ?? "", catalogQuery(c));
  return c.json(page, 200, EDGE_CACHE);
});

// Books Foxing does not carry, from Open Library. The same for every reader, so a browser may keep the answer; one Open Library
// did not give is an empty list that nothing keeps.
catalogRoutes.get("/search/elsewhere", rateLimit("read"), async (c) => {
  const books = await findElsewhere(
    c.get("db"),
    // The zone cache is not in the ambient CacheStorage type.
    (caches as unknown as { default: Cache }).default,
    queryText(c, "q") ?? "",
  );
  return c.json({ books: books ?? [] }, 200, {
    "Cache-Control": books ? "public, max-age=300" : "no-store",
  });
});

// A listed book's cover, passed on from Open Library by the cover's own number. Its pictures reach a browser by way of archive.org's
// many file hosts, which the pages' image policy cannot name, so the page asks here. A cover never changes: a browser keeps it.
catalogRoutes.get("/search/elsewhere/cover/:id", rateLimit("suggest"), async (c) => {
  const id = c.req.param("id");
  const cover = /^[1-9]\d{0,11}$/.test(id)
    ? await covers.fetchCover(covers.openLibraryCover(Number(id), "M")).catch(() => null)
    : null;
  if (!cover) throw errors.notFound("Cover not found.");
  // Read whole from the answer, so never a shared buffer.
  return c.body(cover.bytes as Uint8Array<ArrayBuffer>, 200, {
    "Content-Type": cover.contentType,
    "Cache-Control": "public, max-age=2592000, immutable",
  });
});

catalogRoutes.get("/books", async (c) => {
  return c.json(await views.browse(c.get("db"), catalogQuery(c)), 200, EDGE_CACHE);
});

catalogRoutes.get("/books/:idOrSlug", async (c) => {
  const page = await views.bookPage(c.get("db"), c.req.param("idOrSlug"), {
    amazonTag: c.env.AMAZON_ASSOC_TAG || null,
    bookshopId: c.env.BOOKSHOP_AFFILIATE_ID || null,
  });
  if (!page) throw errors.notFound("Book not found.");
  return c.json(page, 200, EDGE_CACHE);
});

// Per reader (saved position, their clubs), so never edge-cached.
catalogRoutes.get("/books/:idOrSlug/reader", async (c) => {
  const found = await views.readerPage(
    c.get("db"),
    c.get("session")?.id ?? null,
    c.req.param("idOrSlug"),
  );
  if (!found) throw errors.notFound("Book not found.");
  return c.json(found.page);
});

catalogRoutes.get("/authors/:slug", async (c) => {
  const author = await views.author(c.get("db"), c.req.param("slug"));
  if (!author) throw errors.notFound("Author not found.");
  return c.json(author, 200, EDGE_CACHE);
});

// Foxing's Book of the Month (newest first) and the external book clubs' picks.
catalogRoutes.get("/botm", async (c) => {
  return c.json(await catalogRepo.listBotm(c.get("db")), 200, EDGE_CACHE);
});

catalogRoutes.get("/picks", async (c) => {
  return c.json(await catalogRepo.listExternalClubs(c.get("db")), 200, EDGE_CACHE);
});

catalogRoutes.get("/picks/:slug", async (c) => {
  const club = await catalogRepo.getClubBySlug(c.get("db"), c.req.param("slug"));
  if (!club) throw errors.notFound("Book club not found.");
  return c.json(club, 200, EDGE_CACHE);
});

catalogRoutes.get("/awards", async (c) => {
  return c.json(await catalogRepo.listAwards(c.get("db")), 200, EDGE_CACHE);
});

// A shop's button was pressed: the browser posts here by the link's `ping`, so the link itself goes straight to the shop
// (Amazon pays nothing for one sent on through a redirect).
catalogRoutes.post("/buy-clicks/:retailer", rateLimit("write"), async (c) => {
  const retailer = c.req.param("retailer");
  if (retailer !== "bookshop" && retailer !== "amazon") throw errors.notFound("No such shop.");
  await adminRepo.countBuyClick(c.get("db"), retailer);
  return c.body(null, 204);
});

catalogRoutes.get("/awards/:slug", async (c) => {
  const award = await catalogRepo.getAwardBySlug(c.get("db"), c.req.param("slug"));
  if (!award) throw errors.notFound("Award not found.");
  return c.json(award, 200, EDGE_CACHE);
});

// The Chrome extension's list (repositories/catalog/extension.ts), asked for once a day by each browser that has it.
catalogRoutes.get("/extension/books", async (c) =>
  c.json({ books: await catalogRepo.listExtensionBooks(c.get("db")) }, 200, {
    "Cache-Control": "public, max-age=3600, s-maxage=3600",
  }),
);

catalogRoutes.get("/announcements", async (c) =>
  c.json(await views.announcements(c.get("db")), 200, EDGE_CACHE),
);

// The Journal's newest posts.
catalogRoutes.get("/journal", async (c) => {
  const { posts } = await catalogRepo.listPublishedPosts(c.get("db"));
  const cards = posts.map((p) => ({ ...p, publishedAt: p.publishedAt?.getTime() ?? null }));
  return c.json(cards, 200, EDGE_CACHE);
});

// One post to read. A renamed post answers at its old address too: a phone may still hold the old list.
catalogRoutes.get("/journal/:slug", async (c) => {
  const db = c.get("db");
  const asked = c.req.param("slug");
  let post = await catalogRepo.getPostBySlug(db, asked);
  if (!post) {
    const moved = await catalogRepo.getJournalSlugRedirect(db, asked);
    if (moved) post = await catalogRepo.getPostBySlug(db, moved);
  }
  if (!post) throw errors.notFound("Post not found.");
  const [drawn, author, parts] = await Promise.all([
    c.get("drawJournalPost")(c.env, db, post),
    catalogRepo.getJournalAuthor(db, post),
    post.series ? catalogRepo.listJournalSeriesParts(db, post.series) : [],
  ]);
  const page: JournalPost = {
    slug: post.slug,
    title: post.title,
    author,
    publishedAt: post.showPublishedAt ? (post.publishedAt?.getTime() ?? null) : null,
    readingTimeMinutes: post.readingTimeMinutes,
    cover: drawn.cover,
    series: post.series
      ? { name: post.series, parts: parts.map(({ slug, title }) => ({ slug, title })) }
      : null,
    html: drawn.html,
  };
  return c.json(page, 200, EDGE_CACHE);
});

/** Only `ask` reaches the AI tier (Plus only, and only once the reader has agreed to AI help), and it puts aside the picks kept. */
const recommendations = async (c: Context<Env>, ask: boolean) =>
  c.json(
    await getRecommendations(c.get("db"), requireSession(c).id, {
      caller: ask ? c.get("structuredCompanion") : null,
      kv: c.env.APP_KV,
      refresh: ask,
    }),
  );
// A GET shows the picks kept, or the ranking of the reader's own shelves.
catalogRoutes.get("/recommendations", rateLimit("write"), (c) => recommendations(c, false));
catalogRoutes.post("/recommendations", rateLimit("companion"), (c) => recommendations(c, true));
