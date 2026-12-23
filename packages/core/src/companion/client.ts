// The companion's model calls as function types only (dependency-injected), so tests substitute a stub with no network or key.
// The Worker builds the real ones on site-runtime's Anthropic caller.
import type { Usage } from "@dustinedwards/site-runtime/anthropic";

export type CompanionMessage = { role: "user" | "assistant"; content: string };

export type CompanionStreamEvent = { type: "text"; delta: string } | { type: "done"; usage: Usage };

export type CompanionCallArgs = {
  model: string;
  system: string;
  messages: CompanionMessage[];
  maxTokens: number;
  feature?: string;
  /** Prompt caching: true caches the prompt up to its last message for a conversation whose next turn repeats it; unset caches only a system prompt long enough alone. */
  cache?: boolean;
  /** false turns thinking off, for a one-word answer on the fast model. */
  thinking?: false;
  /** The deadline for the whole call, retries included, when it must be shorter than the caller's own. */
  timeoutMs?: number;
};

/** The model's own safeguards declined the request. Asking again changes nothing, so the reader is told so in plain words. */
export class CompanionRefused extends Error {
  constructor() {
    super("The model declined the request.");
    this.name = "CompanionRefused";
  }
}

/** A streamed reply: text deltas, then one `done`. Throws when the reply did not finish (`CompanionRefused` when the model declined), so nothing stores or caches cut-off text as complete. */
export type CompanionCaller = (args: CompanionCallArgs) => AsyncIterable<CompanionStreamEvent>;

export type StructuredCaller = (
  args: CompanionCallArgs,
  schema: Record<string, unknown>,
) => Promise<{ value: unknown; usage: Usage }>;

export type FactChecker = (args: { model: string; system: string; user: string }) => Promise<{
  text: string;
  usage: Usage;
  searches: number;
}>;
