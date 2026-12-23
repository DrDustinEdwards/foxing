// The Worker's companion model callers, on site-runtime's Anthropic caller. A reply that did not finish throws here, so nothing stores it as complete. Null with no key.
import {
  type MessageFailure,
  MODEL_IDS,
  messages,
  stream,
  structured,
} from "@dustinedwards/site-runtime/anthropic";
import { recordAiOutcome } from "@dustinedwards/site-runtime/health";
import { companion } from "@foxing/core";

const APP = "foxing";

function failed(result: MessageFailure): Error {
  return new Error(`The model call did not finish (${result.kind}).`);
}

function outcome(env: Env) {
  return (result: Record<string, unknown>) =>
    recordAiOutcome(env.APP_KV, "companion", {
      ok: result.ok === true,
      kind: typeof result.kind === "string" ? result.kind : null,
    });
}

// Sonnet 5.6 always thinks, and thinking spends output tokens: `low` keeps a reader's answer quick and inside its output cap (the
// Sonnet 5.6 migration guide's step for code that ran without thinking). Haiku refuses the effort setting with a 400.
function request(args: companion.CompanionCallArgs) {
  return {
    model: args.model,
    max_tokens: args.maxTokens,
    system: args.system,
    messages: args.messages,
    ...(args.model === MODEL_IDS.fast ? {} : { output_config: { effort: "low" } }),
    ...(args.thinking === false ? { thinking: { type: "disabled" as const } } : {}),
  };
}

export function anthropicCaller(env: Env): companion.CompanionCaller | null {
  if (!env.ANTHROPIC_API_KEY) return null;
  return async function* call(args) {
    for await (const event of stream(env, APP, request(args), {
      feature: args.feature,
      cache: args.cache,
      onResult: outcome(env),
    })) {
      if (event.type === "text") yield event;
      // Only a reader's own request says the AI would not answer. The screen and the fact check read the kind from `failed`.
      else if (!event.result.ok)
        throw event.result.kind === "refusal"
          ? new companion.CompanionRefused()
          : failed(event.result);
      else {
        yield { type: "done", usage: event.result.usage };
      }
    }
  };
}

export function anthropicStructured(env: Env): companion.StructuredCaller | null {
  if (!env.ANTHROPIC_API_KEY) return null;
  return async (args, schema) => {
    const result = await structured(env, APP, request(args), schema, {
      feature: args.feature,
      timeoutMs: args.timeoutMs,
      onResult: outcome(env),
    });
    if (!result.ok) throw failed(result);
    return { value: result.value, usage: result.usage };
  };
}

// britannica.com is not here: it blocks Anthropic's crawler, and one blocked domain makes the whole request a 400 (FOXING-X, 12-15).
const FACT_CHECK_DOMAINS = [
  "en.wikipedia.org",
  "gutenberg.org",
  "standardebooks.org",
  "isfdb.org",
  "loc.gov",
  "archive.org",
  "openlibrary.org",
];

export function anthropicFactChecker(env: Env): companion.FactChecker | null {
  if (!env.ANTHROPIC_API_KEY) return null;
  return async ({ model, system, user }) => {
    const result = await messages(
      env,
      APP,
      {
        model,
        // 6000 tokens cut the reply off (max_tokens) on 8 of 10 trial books, and each cut-off call was billed and retried.
        max_tokens: 16000,
        system,
        messages: [{ role: "user", content: user }],
        tools: [
          {
            type: "web_search_20250305",
            name: "web_search",
            max_uses: 3,
            allowed_domains: FACT_CHECK_DOMAINS,
          },
        ],
      },
      { feature: "catalog-fact-check", timeoutMs: 180_000, onResult: outcome(env) },
    );
    if (!result.ok) throw failed(result as MessageFailure);
    const searches = (result.content as { type: string; name?: string }[]).filter(
      (b) => b.type === "server_tool_use" && b.name === "web_search",
    ).length;
    return { text: result.text, usage: result.usage, searches };
  };
}
