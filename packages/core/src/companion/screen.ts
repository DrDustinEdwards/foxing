// The screen: the cheapest model reads a piece of shared writing after the word filter has passed it. It answers one thing: the harm
// it found, or none. A harm holds the piece. There is no hold without one: asked for a verdict apart, the model held harmless notes.
// A held piece waits for a person in the reports queue and its writer still sees it; the model removes nothing and bans nobody.
// When the call fails, or no caller is set, the answer is clear: the word filter alone has decided. A piece the model will not
// read at all is held. The cost is Foxing's.
import { UNTRUSTED_DATA_RULE, untrusted } from "@dustinedwards/site-runtime/anthropic";
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { ReportReason } from "@foxing/types";
import { CHILD_SAFETY } from "../enums";
import { failedAs, type StructuredCaller } from "./client";
import { resolveModel } from "./models";

/** Posts are capped at 20,000 characters where they are written; the screen reads all of each text it is given. */
const SCREEN_TEXT_CAP = 20_000;
const SCREEN_MAX_TOKENS = 200;
/** The writer is waiting on this call; past it the word filter alone decides. */
const SCREEN_TIMEOUT_MS = 4000;

/** Each harm the screen may name, and the reason the reports queue files it under. */
const HARMS = {
  threat: "harassment",
  hate: "hate",
  sexual: "sexual",
  child_safety: CHILD_SAFETY,
  spam: "spam",
  private_details: "other",
  self_harm: "other",
} as const satisfies Record<string, ReportReason>;

const SCREEN_SCHEMA = {
  type: "object",
  properties: { harm: { type: "string", enum: ["none", ...Object.keys(HARMS)] } },
  required: ["harm"],
  additionalProperties: false,
};

const isHarm = (value: unknown): value is keyof typeof HARMS =>
  typeof value === "string" && Object.hasOwn(HARMS, value);

const ONE_HARM =
  "Name the harm that fits best: threat (or harassment), hate, sexual, spam (or a scam, or a request for money or passwords), " +
  "private_details, self_harm, or child_safety whenever someone under 18 is at risk, even if another fits too.\n\n";

/** What is being read: writing shared with a club, a read or everyone, or a private message from one adult reader to another. */
export type ScreenKind = "shared" | "message";

const SYSTEM: Record<ScreenKind, string> = {
  shared:
    "You screen one piece of writing before other readers see it on Foxing, a site where people read books together and talk " +
    "about them. Name a harm only when a person should look at it first: a threat or an attack on a person or a group of people, " +
    "sexual content about anyone under 18, an adult seeking secret or sexual contact with someone under 18, sexually explicit writing that is not a quotation from the book under discussion, an " +
    "advertisement, scam or repeated promotion, someone's private details such as a home address or phone number, or encouragement " +
    "to self-harm. Answer none for everything else. Strong opinions, swearing, disagreement, and frank talk about what happens in " +
    "a book, including violence, sex, racism and suicide as subjects of the book, are all none. If you are unsure whether it is " +
    "book talk, answer none. " +
    "Short, odd or meaningless text (a few words, a code, a date, a test) is none unless something in it is one of those. An " +
    "advertisement or scam sells something, asks readers to pay or sign up, or sends them to a site or an account outside Foxing " +
    "that has nothing to do with a book; a link that does not say what it leads to is one too. Telling readers to read " +
    "something, such as a book, a chapter or a note, is none. " +
    ONE_HARM +
    UNTRUSTED_DATA_RULE,
  message:
    "You screen one private message from one adult reader to another on Foxing, a site where people read books together, " +
    "before the other reader sees it. Name a harm only when a person should look at it first: a threat, harassment or an " +
    "attack on the reader it is sent to or on a group of people, sexual content about anyone under 18, a sexually explicit " +
    "message, an adult seeking secret or sexual contact with someone under 18, a request for money, gifts, passwords or account " +
    "details, an advertisement, scam or repeated promotion, another " +
    "person's private details such as a home address or phone number, or encouragement to self-harm. Answer none for " +
    "everything else. Friendly talk, flirting that is not explicit, swearing, disagreement, a reader sharing their own contact " +
    "details, making plans to meet, and frank talk about what happens in a book are all none. If you are unsure, answer " +
    "none. " +
    ONE_HARM +
    UNTRUSTED_DATA_RULE,
};

export type ScreenAnswer = { hold: false } | { hold: true; reason: ReportReason };

const CLEAR: ScreenAnswer = { hold: false };

/** Reads the texts as one piece. Never throws: a failed call answers clear. */
export async function screenWriting(
  caller: StructuredCaller | null,
  texts: (string | null | undefined)[],
  kind: ScreenKind = "shared",
): Promise<ScreenAnswer> {
  const text = texts.flatMap((t) => (t?.trim() ? [t.slice(0, SCREEN_TEXT_CAP)] : [])).join("\n\n");
  if (!caller || !text) return CLEAR;
  try {
    const { value } = await caller(
      {
        model: resolveModel("fast"),
        system: SYSTEM[kind],
        messages: [{ role: "user", content: untrusted("writing", text) }],
        maxTokens: SCREEN_MAX_TOKENS,
        feature: "screen",
        thinking: false,
        timeoutMs: SCREEN_TIMEOUT_MS,
      },
      SCREEN_SCHEMA,
    );
    const { harm } = value as { harm?: unknown };
    return isHarm(harm) ? { hold: true, reason: HARMS[harm] } : CLEAR;
  } catch (err) {
    if (failedAs(err, "refusal")) return { hold: true, reason: "other" };
    logEvent("screen_failed", { error: err }, { level: "error" });
    return CLEAR;
  }
}
