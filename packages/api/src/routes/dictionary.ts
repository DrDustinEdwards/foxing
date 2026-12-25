// The free word lookup, signed in or not: one answer from dictionary_words (Wiktionary's text, credited in every entry), no
// outside call.
import { dictionaryDomain, dictionaryRepo } from "@foxing/core";
import { Hono } from "hono";
import { rateLimit } from "../middleware/rate-limit";
import type { Env } from "../types";

export const dictionaryRoutes = new Hono<Env>();

// A word's entry is the same for every reader and changes only when the dictionary is loaded again. A miss is not
// kept: the word may be there after the next load.
const BROWSER_CACHE = { "Cache-Control": "private, max-age=86400" };

dictionaryRoutes.get("/dictionary/:word", rateLimit("suggest"), async (c) => {
  const asked = c.req.query("language") ?? "";
  const language = /^[a-z]{2,3}$/.test(asked) ? asked : dictionaryDomain.DICTIONARY_LANGUAGE;
  const entry = await dictionaryRepo.lookup(c.get("db"), language, c.req.param("word"));
  return c.json({ entry }, 200, entry ? BROWSER_CACHE : undefined);
});
