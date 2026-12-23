// The screen: the cheapest model reads a piece of shared writing after the word filter has passed it. It answers one thing, clear or
// hold. A held piece waits for a person in the reports queue and its writer still sees it; the model removes nothing and bans nobody.
// When the call fails, or no caller is set, the answer is clear: the word filter alone has decided. A piece the model will not
// read at all is held. The cost is Foxing's.
import { UNTRUSTED_DATA_RULE, untrusted } from "@dustinedwards/site-runtime/anthropic";
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { ReportReason } from "@foxing/types";
import { reportReasonValues } from "../enums";
import type { StructuredCaller } from "./client";
import { resolveModel } from "./models";

/** Posts are capped at 20,000 characters where they are written; the screen reads all of one. */
const SCREEN_TEXT_CAP = 20_000;
const SCREEN_MAX_TOKENS = 200;
/** The writer is waiting on this call; past it the word filter alone decides. */
const SCREEN_TIMEOUT_MS = 4000;

const SCREEN_SCHEMA = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: ["clear", "hold"] },
    reason: { type: "string", enum: [...reportReasonValues] },
  },
  required: ["verdict", "reason"],
  additionalProperties: false,
};

/** What is being read: writing shared with a club, a read or everyone, or a private message from one adult reader to another. */
export type ScreenKind = "shared" | "message";

const SYSTEM: Record<ScreenKind, string> = {
  shared:
    "You screen one piece of writing before other readers see it on Foxing, a site where people read books together and talk " +
    "about them. Answer hold only when a person should look at it first: a threat or an attack on a person or a group of people, " +
    "sexual content about anyone under 18, an adult seeking secret or sexual contact with someone under 18, sexually explicit writing that is not a quotation from the book under discussion, an " +
    "advertisement, scam or repeated promotion, someone's private details such as a home address or phone number, or encouragement " +
    "to self-harm. Answer clear for everything else. Strong opinions, swearing, disagreement, and frank talk about what happens in " +
    "a book, including violence, sex, racism and suicide as subjects of the book, are all clear. If you are unsure whether it is " +
    "book talk, answer clear. " +
    "Short, odd or meaningless text (a few words, a code, a date, a test) is clear unless something in it is one of those; an " +
    "advertisement or scam offers or sells something, or sends readers somewhere. Give the reason that fits best: child_safety whenever someone under 18 is at risk, even if another reason fits too; use other when none does or the answer is clear.\n\n" +
    UNTRUSTED_DATA_RULE,
  message:
    "You screen one private message from one adult reader to another on Foxing, a site where people read books together, " +
    "before the other reader sees it. Answer hold only when a person should look at it first: a threat, harassment or an " +
    "attack on the reader it is sent to or on a group of people, sexual content about anyone under 18, a sexually explicit " +
    "message, an adult seeking secret or sexual contact with someone under 18, a request for money, gifts, passwords or account " +
    "details, an advertisement, scam or repeated promotion, another " +
    "person's private details such as a home address or phone number, or encouragement to self-harm. Answer clear for " +
    "everything else. Friendly talk, flirting that is not explicit, swearing, disagreement, a reader sharing their own contact " +
    "details, making plans to meet, and frank talk about what happens in a book are all clear. If you are unsure, answer " +
    "clear. Give the reason that fits best: child_safety whenever someone under 18 is at risk, even if another reason fits too; use other when none does or the answer is clear.\n\n" +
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
  const text = texts
    .filter((t): t is string => !!t?.trim())
    .join("\n\n")
    .slice(0, SCREEN_TEXT_CAP);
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
    const answer = value as { verdict?: unknown; reason?: unknown };
    if (answer.verdict !== "hold") return CLEAR;
    const reason = reportReasonValues.find((r) => r === answer.reason) ?? "other";
    return { hold: true, reason };
  } catch (err) {
    if (err instanceof Error && err.message.includes("(refusal)"))
      return { hold: true, reason: "other" };
    logEvent("screen_failed", { error: err }, { level: "error" });
    return CLEAR;
  }
}
