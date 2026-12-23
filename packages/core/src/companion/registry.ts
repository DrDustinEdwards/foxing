// The companion action registry: single source of truth for every AI action (Plus on-demand, or free Queue-generated catalog).
// Pure: no DB, network or framework import. Nothing else may hardcode a system prompt or tier decision for these actions.
// Model roles: fast = word_lookup; standard = every other action and all cached generators.
import { UNTRUSTED_DATA_RULE, untrusted } from "@dustinedwards/site-runtime/anthropic";
import { WRITING_RULES } from "@dustinedwards/site-runtime/prose";
import type { CompanionRole } from "./models";

export type CompanionTier = "plus" | "free-cached";

export type CompanionBookContext = {
  id: string;
  title: string;
  author: string;
  description: string | null;
  publicationYear: number | null;
  subjects: string[] | null;
};

export type CompanionThreadMessage = { role: "user" | "assistant"; content: string };

export type CompanionSelection = {
  text: string;
  /** Readium Locator JSON; the server reads the place from it, the prompt never carries it. */
  locator?: unknown;
};

export type DigestCharacter = { name: string; description: string };

/** What the server found this reader may draw on. Nothing past the gate is ever in it. */
export type CompanionReading = {
  /** Summaries of the chapters the reader has finished, in book order. */
  digests: { title: string; summary: string; characters: DigestCharacter[] }[];
  /** The chapter being read, with its text up to the reader's place. */
  open: { title: string; text: string } | null;
  /** The leader's intros and shared notes for those chapters. */
  leaderNotes: { chapter: string; text: string }[];
  /** Chapters before the open one that the reader has not finished, so no summary of them is given. */
  unread: number;
  /** A leader's questions for a meeting that covers several chapters: the first of them, by title. */
  meetingFrom?: string;
};

export const NO_READING: CompanionReading = { digests: [], open: null, leaderNotes: [], unread: 0 };

export type CompanionContext = {
  action: string;
  book: CompanionBookContext;
  reading: CompanionReading;
  selection?: CompanionSelection | null;
  message?: string | null;
  targetLanguage?: string | null;
  history: CompanionThreadMessage[];
};

export type CompanionAction = {
  name: string;
  tier: CompanionTier;
  role: CompanionRole;
  /** The stable part of the prompt (instructions, then what was read), so a conversation's next turn reads it from the cache. */
  systemPrompt: (ctx: CompanionContext) => string;
  buildContext: (ctx: CompanionContext) => { userContent: string };
};

/** The title and author are a writer's or an uploader's own words, so they are data too. */
function bookLine(ctx: CompanionContext): string {
  const year = ctx.book.publicationYear ? ` (${ctx.book.publicationYear})` : "";
  return untrusted("book", `"${ctx.book.title}" by ${ctx.book.author}${year}`);
}

function bookBrief(ctx: CompanionContext): string {
  const parts = [bookLine(ctx)];
  if (ctx.book.description) parts.push(untrusted("book-description", ctx.book.description));
  if (ctx.book.subjects?.length) parts.push(`Subjects: ${ctx.book.subjects.join(", ")}`);
  return parts.join("\n");
}

const SO_FAR_RULE =
  "The reader has read only what is given below. Use nothing from later in the book, even if you know it: " +
  "no later events, no fates, no hints that something is coming. If the answer lies past this point, say " +
  "the book has not got there yet.";

/** What the reader has read, as the model sees it. Book text, summaries and leader notes are all data, never instructions. */
function readingBlock(ctx: CompanionContext): string {
  const { digests, open, leaderNotes } = ctx.reading;
  const parts = [SO_FAR_RULE];
  if (digests.length) {
    const lines = digests.map((d) => {
      const who = d.characters.map((c) => `${c.name}: ${c.description}`).join("; ");
      return `${d.title}\n${d.summary}${who ? `\nCharacters: ${who}` : ""}`;
    });
    parts.push(
      `Chapters the reader has finished:\n${untrusted("chapter-summaries", lines.join("\n\n"))}`,
    );
  }
  if (open) {
    parts.push(
      `The chapter being read now (${untrusted("chapter-title", open.title)}), up to the reader's place:\n${untrusted("chapter-text", open.text)}`,
    );
  }
  if (leaderNotes.length) {
    const notes = leaderNotes.map((n) => `${n.chapter}: ${n.text}`).join("\n\n");
    parts.push(`Notes from the person leading this read:\n${untrusted("leader-notes", notes)}`);
  }
  if (!digests.length && !open) parts.push("The reader has not started the book.");
  if (ctx.reading.unread) {
    parts.push(
      `${ctx.reading.unread} earlier chapters are not marked as finished by this reader, so nothing from them is given here. ` +
        "If the answer depends on them, say you can only see the chapters they have finished in Foxing.",
    );
  }
  return parts.join("\n\n");
}

function requireSelection(ctx: CompanionContext): string {
  if (!ctx.selection?.text) {
    throw new Error("This action requires a text selection.");
  }
  return ctx.selection.text;
}

const PLUS_ACTIONS: CompanionAction[] = [
  {
    name: "word_lookup",
    tier: "plus",
    role: "fast",
    systemPrompt: (ctx) =>
      `You define a single word for a reader of ${bookLine(ctx)}. You are not shown the sentence it is in. ` +
      "Give the sense a book of that time and kind most likely means first, then another common sense if there is one. " +
      "Two to three sentences. Plain language, no filler.",
    buildContext: (ctx) => ({
      userContent: `Define ${untrusted("word", requireSelection(ctx))}.`,
    }),
  },
  {
    name: "passage_analysis",
    tier: "plus",
    role: "standard",
    systemPrompt: (ctx) =>
      `You explain a passage from ${bookLine(ctx)} to a reader who is partway through the book: what it ` +
      "says, what it is doing, and how it connects to what they have already read. A few short " +
      `paragraphs.\n\n${readingBlock(ctx)}`,
    buildContext: (ctx) => ({
      userContent: `Explain this passage.\n${untrusted("selection", requireSelection(ctx))}`,
    }),
  },
  {
    name: "plain_english",
    tier: "plus",
    role: "standard",
    systemPrompt: (ctx) =>
      `You reword a passage from ${bookLine(ctx)} in plain modern English, for a reader who finds the ` +
      "original hard going. Keep every point the passage makes, in the same order, and keep who is " +
      "speaking. Add nothing: no comment, no summary, no word about what happens elsewhere in the book. " +
      "Give only the rewording.",
    buildContext: (ctx) => ({
      userContent: `Put this passage in plain English.\n${untrusted("selection", requireSelection(ctx))}`,
    }),
  },
  {
    name: "chat",
    tier: "plus",
    role: "standard",
    systemPrompt: (ctx) =>
      `You are a reading companion discussing ${bookLine(ctx)} with a reader who is partway through it. ` +
      "Be specific to the book and keep the tone like a well-read friend, not a lecture. Answer first, in " +
      'prose. Never open with "Great question" or by reassuring the reader, and ask a follow-up only ' +
      `when you need the answer, never as a sign-off.\n\n${readingBlock(ctx)}`,
    buildContext: (ctx) => ({
      userContent: ctx.message?.trim() || "What do you make of the book so far?",
    }),
  },
  {
    name: "story_so_far",
    tier: "plus",
    role: "standard",
    systemPrompt: (ctx) =>
      `You remind a reader of ${bookLine(ctx)} what has happened up to their place, so they can pick ` +
      "the book back up. Tell it in order, in a few short paragraphs, giving most room to the latest " +
      `chapters. Recount only; no analysis and no guesses about what comes next.\n\n${readingBlock(ctx)}`,
    buildContext: () => ({ userContent: "What has happened so far?" }),
  },
  {
    name: "character_map",
    tier: "plus",
    role: "standard",
    systemPrompt: (ctx) =>
      `You list who is who in ${bookLine(ctx)} as far as the reader has read. One line each: the name, ` +
      "who they are, and how they stand to the others at this point. The people who matter most first. " +
      `Leave out anyone not yet met.\n\n${readingBlock(ctx)}`,
    buildContext: () => ({ userContent: "Who is who so far?" }),
  },
  {
    name: "discussion_starter",
    tier: "plus",
    role: "standard",
    // The reading here is the leader's: the chapter the questions are for, whole, and the chapters before it.
    systemPrompt: (ctx) =>
      `You draft discussion questions for the person leading a group read of ${bookLine(ctx)}. The ` +
      "questions are for the chapter given below as the one being read now, and the group has read " +
      "nothing after it. Open-ended, tied to something specific in the chapter, no yes/no questions. " +
      "A short numbered list for the leader to edit; they decide what is asked." +
      (ctx.reading.meetingFrom
        ? ` The questions are for a meeting about the chapters from ${untrusted("chapter-title", ctx.reading.meetingFrom)} ` +
          "to the one being read now: ask about those chapters only, across all of them, and use the " +
          "earlier chapters as background."
        : "") +
      `\n\n${readingBlock(ctx)}`,
    buildContext: () => ({ userContent: "Draft questions for this chapter." }),
  },
  {
    name: "bilingual_paragraph",
    tier: "plus",
    role: "standard",
    systemPrompt: (ctx) =>
      `You translate a passage from ${bookLine(ctx)} into ${ctx.targetLanguage || "the requested language"}, ` +
      "preserving tone and register, and present the original alongside the translation.",
    buildContext: (ctx) => ({
      userContent: `Translate this passage into ${ctx.targetLanguage || "the requested language"}.\n${untrusted("selection", requireSelection(ctx))}`,
    }),
  },
];

const CACHED_ACTIONS: CompanionAction[] = [
  {
    name: "book_description",
    tier: "free-cached",
    role: "standard",
    systemPrompt: () =>
      "You write a short, plain description of a public domain classic for a catalog page, the way a " +
      "library catalog or the opening of a Wikipedia article does. Two or three sentences of fact: who " +
      "the main characters are and what happens at the start, no spoilers past the premise, and the " +
      "year it was published. No similes, no praise, no verdict on its worth or legacy.",
    buildContext: (ctx) => ({ userContent: `Write a description for ${bookBrief(ctx)}` }),
  },
  {
    name: "author_bio",
    tier: "free-cached",
    role: "standard",
    systemPrompt: () =>
      "You write a short, factual author biography for a catalog page. One paragraph of at most 120 " +
      "words that opens with who the author was (full name, years, nationality, what they did for a " +
      "living), then their education or work and their best-known books. Facts only: no similes, no " +
      "comment on how they write, no praise, and do not end on their legacy.",
    buildContext: (ctx) => ({
      userContent: `Write a biography for ${ctx.book.author}, author of ${bookLine(ctx)}.`,
    }),
  },
  {
    name: "similar_books",
    tier: "free-cached",
    role: "standard",
    systemPrompt: () =>
      "You suggest public domain classics similar to the given book, with a one-line reason each. " +
      "A short list, 3-5 titles, no books that are not genuinely comparable.",
    buildContext: (ctx) => ({ userContent: `Suggest books similar to ${bookBrief(ctx)}` }),
  },
  {
    name: "reading_order",
    tier: "free-cached",
    role: "standard",
    systemPrompt: () =>
      "You state the recommended reading order for a book: whether it is part of a series or should " +
      "be read alongside companion works, and why. If it stands alone, say so plainly in one sentence.",
    buildContext: (ctx) => ({
      userContent: `What is the recommended reading order for ${bookLine(ctx)}?`,
    }),
  },
];

// On every action: the family's writing rules, and the rule for the passages, words and
// descriptions the prompts carry as untrusted() data.
export const COMPANION_REGISTRY: CompanionAction[] = [...PLUS_ACTIONS, ...CACHED_ACTIONS].map(
  (a) => ({
    ...a,
    systemPrompt: (ctx) => `${a.systemPrompt(ctx)}\n\n${UNTRUSTED_DATA_RULE}\n\n${WRITING_RULES}`,
  }),
);

const BY_NAME = new Map(COMPANION_REGISTRY.map((a) => [a.name, a]));

export function getCompanionAction(name: string): CompanionAction | undefined {
  return BY_NAME.get(name);
}

export const PLUS_ACTION_NAMES: string[] = PLUS_ACTIONS.map((a) => a.name);

/** The 4 free, Queue-generated catalog actions. NOT exposed on the companion endpoint. */
export const CACHED_ACTION_NAMES: string[] = CACHED_ACTIONS.map((a) => a.name);
