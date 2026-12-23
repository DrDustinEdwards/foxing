import { env } from "cloudflare:test";
import { companion } from "@foxing/core";
import { afterEach, expect, it, vi } from "vitest";
import { anthropicCaller, anthropicStructured } from "~/lib/anthropic.server";

afterEach(() => vi.unstubAllGlobals());

const sse = (events: [string, unknown][]) =>
  new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });

const keyed = { ...env, ANTHROPIC_API_KEY: "sk-test" } as unknown as Env;
const usage = { input_tokens: 5, output_tokens: 1 };
const args = {
  model: companion.resolveModel("fast"),
  system: "s",
  messages: [{ role: "user" as const, content: "q" }],
  maxTokens: 50,
  feature: "test",
};

it("a request the model declines throws CompanionFailed with its kind, streamed or structured", async () => {
  vi.stubGlobal("fetch", async () =>
    sse([
      ["message_start", { type: "message_start", message: { id: "m", usage } }],
      [
        "message_delta",
        { type: "message_delta", delta: { stop_reason: "refusal" }, usage: { output_tokens: 1 } },
      ],
      ["message_stop", { type: "message_stop" }],
    ]),
  );
  const call = anthropicCaller(keyed);
  const read = async () => {
    for await (const event of call!(args)) expect(event.type).not.toBe("done");
  };
  await expect(read()).rejects.toSatisfy((err) => companion.failedAs(err, "refusal"));

  vi.stubGlobal("fetch", async () =>
    Response.json({ id: "m", type: "message", content: [], stop_reason: "refusal", usage }),
  );
  await expect(
    anthropicStructured(keyed)!(args, { type: "object", properties: {} }),
  ).rejects.toSatisfy((err) => companion.failedAs(err, "refusal"));
});

it("holds a piece the model will not read", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ id: "m", type: "message", content: [], stop_reason: "refusal", usage }),
  );
  expect(await companion.screenWriting(anthropicStructured(keyed), ["anything"])).toEqual({
    hold: true,
    reason: "other",
  });
});
