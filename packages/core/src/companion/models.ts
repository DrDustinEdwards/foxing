// Every model id the companion calls, by ROLE (fast|standard): site-runtime's MODEL_IDS, the network's one
// registry, so a model change is made there once and reaches every site. The registry never holds a family alias
// ("sonnet", "opus", "haiku"): this is a paid, quota-bounded, safety-evaluated path, and a silent model swap breaks the
// cost math and invalidates the eval. When site-runtime changes a pinned model, RE-RUN THE D10 ADVERSARIAL EVAL (node
// --experimental-strip-types packages/core/eval/companion-eval.mjs).
import { costMicros } from "@dustinedwards/site-runtime/ai-engine";
import { MODEL_IDS, type TokenCounts, type Usage } from "@dustinedwards/site-runtime/anthropic";

export const MODELS = { fast: MODEL_IDS.fast, standard: MODEL_IDS.standard };

export type CompanionRole = keyof typeof MODELS;

export function resolveModel(role: CompanionRole): string {
  return MODELS[role];
}

type Tokens = TokenCounts & { long?: TokenCounts };

/** What one call cost in millionths of a dollar, cache reads and writes included (site-runtime PRICES). Throws on a model with no price, never counting it as free. */
export function callCostMicros(role: CompanionRole, usage: Tokens): number {
  const micros = costMicros(MODELS[role], usage);
  if (micros === null) throw new Error(`no listed price for ${MODELS[role]}`);
  return micros;
}

/** The same in whole cents, rounded up so quota math never undercounts. */
export const estimateCostCents = (role: CompanionRole, usage: Tokens): number =>
  Math.ceil(callCostMicros(role, usage) / 10_000);

export function emptyUsage(): Usage {
  const none = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 };
  return { ...none, long: { ...none } };
}

/**
 * Per-role output cap, so a single call cannot itself blow past the monthly ceiling. Standard carries about 1,024 tokens of room
 * for the thinking Sonnet 5.6 does before it answers (its migration guide's figure for chat at low effort); thinking is billed as output.
 */
export const MAX_OUTPUT_TOKENS: Record<CompanionRole, number> = {
  fast: 400,
  standard: 2200,
};
