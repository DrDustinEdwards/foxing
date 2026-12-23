// Generates the free-cached catalog actions a book has none of yet into book_ai_cache, for the Queue consumer. These texts are public
// catalog pages, so a reply that did not finish or trips a high prose finding (refusal, cutoff note, blank, chatbot markup, blurb tell)
// is never written: generation throws, and the queue's next try makes only what is still missing.
import { checkProse, OUT_OF_PLACE } from "@dustinedwards/site-runtime/prose";
import type { Db } from "../db";
import * as companionRepo from "../repositories/companion";
import type { CompanionCaller } from "./client";
import { MAX_OUTPUT_TOKENS, resolveModel } from "./models";
import {
  CACHED_ACTION_NAMES,
  type CompanionBookContext,
  type CompanionContext,
  getCompanionAction,
  NO_READING,
} from "./registry";

export async function generateCachedActionsForBook(
  db: Db,
  caller: CompanionCaller,
  book: CompanionBookContext,
): Promise<void> {
  const stored = new Set(
    (await companionRepo.listCachedActions(db, book.id)).map((row) => row.action),
  );
  for (const name of CACHED_ACTION_NAMES) {
    const def = getCompanionAction(name);
    if (!def || stored.has(name)) continue;

    const ctx: CompanionContext = { action: name, book, reading: NO_READING, history: [] };
    const model = resolveModel(def.role);
    let text = "";
    for await (const event of caller({
      model,
      system: def.systemPrompt(ctx),
      messages: [{ role: "user", content: def.buildContext(ctx).userContent }],
      maxTokens: MAX_OUTPUT_TOKENS[def.role],
      feature: "catalog-cache",
    }))
      if (event.type === "text") text += event.delta;

    // A word on the stock list that is part of the book's own title or author ("Lyrical Ballads", "His
    // Masterpiece") is a name, not a habit: the reply must be free to say it.
    const own = `${book.title} ${book.author}`.toLowerCase();
    const allow = OUT_OF_PLACE.filter((w) => own.includes(w));
    const findings = checkProse(text, { allow }).filter(
      (i) => i.severity === "high" || i.severity === "critical",
    );
    if (findings.length) {
      throw new Error(
        `${name} for ${book.id} failed the prose check: ${findings.map((i) => i.check).join(", ")}`,
      );
    }
    await companionRepo.upsertCachedAction(db, book.id, name, text, model);
  }
}
