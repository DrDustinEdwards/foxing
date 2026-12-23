// Chapter digests: one stored summary and character list per chapter, made when first needed and again after its writer saves new text
// (release-chapters.ts drops it). They are what story_so_far, character_map and every answer know of the chapters a reader has
// finished, so a question never carries the whole book. A digest belongs to the book, not the reader: its cost is Foxing's, not the
// reader's quota. A row with no text_hash marks a chapter as waiting on the queue; one with no summary, as text the model will not
// summarize.
import { sha256Hex } from "@dustinedwards/site-runtime/encoding";
import { UNTRUSTED_DATA_RULE, untrusted } from "@dustinedwards/site-runtime/anthropic";
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { Db } from "../db";
import * as companionRepo from "../repositories/companion";
import { failedAs, type StructuredCaller } from "./client";
import { resolveModel } from "./models";
import type { CompanionReading, DigestCharacter } from "./registry";

/** A chapter longer than this is digested from its first part only; about 40,000 tokens, far past any chapter in the catalog's novels. */
const DIGEST_TEXT_CAP = 120_000;
const DIGEST_MAX_TOKENS = 2000;
/** How many missing digests one request makes itself before it asks the reader to wait for the queue. */
export const DIGESTS_PER_REQUEST = 6;
/** A chapter sent to the queue is not sent again for this long. */
const QUEUED_FOR_MS = 10 * 60_000;
/** What the model is told of a chapter it would not summarize. */
const NO_SUMMARY = "There is no summary of this chapter.";

const DIGEST_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    characters: {
      type: "array",
      items: {
        type: "object",
        properties: { name: { type: "string" }, description: { type: "string" } },
        required: ["name", "description"],
        additionalProperties: false,
      },
    },
  },
  required: ["summary", "characters"],
  additionalProperties: false,
};

const SYSTEM =
  "You summarize one chapter of a book for a reading app. The summary is later shown to an assistant that helps " +
  "a reader who has finished this chapter and nothing after it. Write what happens in this chapter, in order, " +
  "in 80 to 150 words of plain prose: events, who did what, and what changed. Then list each person who " +
  "appears or is spoken of, with one line on who they are as this chapter shows them. Use only the text " +
  `given. Never add what happens later in the book, even if you know the book.\n\n${UNTRUSTED_DATA_RULE}`;

function parseDigest(value: unknown): { summary: string; characters: DigestCharacter[] } {
  const v = value as { summary?: unknown; characters?: unknown };
  if (typeof v?.summary !== "string" || !v.summary.trim() || !Array.isArray(v.characters)) {
    throw new Error("The chapter digest came back in the wrong shape.");
  }
  const characters = v.characters.filter(
    (c): c is DigestCharacter => typeof c?.name === "string" && typeof c?.description === "string",
  );
  return { summary: v.summary.trim(), characters };
}

export type DigestChapter = { id: string; title: string };
export type DigestBook = { id: string; title: string; author: string };

/** Makes and stores one chapter's digest unless the stored one already matches this text. */
export async function digestChapter(
  db: Db,
  caller: StructuredCaller,
  book: DigestBook,
  chapter: DigestChapter,
  text: string,
): Promise<void> {
  const hash = await sha256Hex(text);
  const [stored] = await companionRepo.listDigests(db, [chapter.id]);
  if (stored?.textHash === hash) return;
  const model = resolveModel("standard");
  const made = await caller(
    {
      model,
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content:
            `Book: ${untrusted("book", `"${book.title}" by ${book.author}`)}\nChapter: ${untrusted("chapter-title", chapter.title)}\n` +
            untrusted("chapter-text", text.slice(0, DIGEST_TEXT_CAP)),
        },
      ],
      maxTokens: DIGEST_MAX_TOKENS,
      feature: "chapter-digest",
    },
    DIGEST_SCHEMA,
  ).then(
    ({ value }) => parseDigest(value),
    (err: unknown) => {
      // The same text would be declined or cut off again, so that is kept and answers go on without this chapter.
      if (!failedAs(err, "refusal", "truncated")) throw err;
      logEvent(
        "chapter_digest_failed",
        { book_id: book.id, chapter_id: chapter.id, error: err },
        { level: "warn" },
      );
      return { summary: "", characters: [] };
    },
  );
  await companionRepo.upsertDigest(db, { chapterId: chapter.id, textHash: hash, model, ...made });
}

export type DigestDeps = {
  caller: StructuredCaller;
  /** The chapter's whole plain text. */
  readText: (chapter: DigestChapter) => Promise<string>;
  /** Hands the chapters this request will not make itself to the background queue. */
  enqueue: (chapterIds: string[]) => Promise<void>;
};

/**
 * The digests of `chapters`, in the order given. Missing ones are made here, a few at a time; when more are missing than one request
 * should wait for, or one could not be made just now, they go to the queue and `pending` says how many, so the caller can ask the
 * reader to come back.
 */
export async function digestsFor(
  db: Db,
  deps: DigestDeps,
  book: DigestBook,
  chapters: DigestChapter[],
): Promise<{ digests: CompanionReading["digests"]; pending: number }> {
  const stored = async () =>
    new Map(
      (
        await companionRepo.listDigests(
          db,
          chapters.map((c) => c.id),
        )
      ).map((d) => [d.chapterId, d]),
    );
  let have = await stored();
  const later = async (wanted: DigestChapter[]) => {
    const unsent = wanted
      .map((c) => c.id)
      .filter((id) => !((have.get(id)?.createdAt.getTime() ?? 0) > Date.now() - QUEUED_FOR_MS));
    if (unsent.length) {
      await deps.enqueue(unsent);
      await companionRepo.markDigestsQueued(db, unsent, resolveModel("standard"));
    }
    return { digests: [], pending: wanted.length };
  };
  const missing = chapters.filter((c) => !have.get(c.id)?.textHash);
  if (missing.length > DIGESTS_PER_REQUEST) return later(missing);
  if (missing.length) {
    const made = await Promise.allSettled(
      missing.map(async (c) => digestChapter(db, deps.caller, book, c, await deps.readText(c))),
    );
    const failed = made.flatMap((r, i) => (r.status === "rejected" ? [{ ...r, i }] : []));
    if (failed.length) {
      logEvent(
        "chapter_digest_failed",
        { book_id: book.id, failed: failed.length, error: failed[0].reason },
        { level: "error" },
      );
      return later(failed.map(({ i }) => missing[i]));
    }
    have = await stored();
  }
  const digests = chapters.flatMap((c) => {
    const d = have.get(c.id);
    return d
      ? [{ title: c.title, summary: d.summary || NO_SUMMARY, characters: d.characters }]
      : [];
  });
  return { digests, pending: 0 };
}
