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

it("sends low effort to the fast and the standard model, and turns thinking off only when asked", async () => {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return Response.json({ id: "m", type: "message", content: [], stop_reason: "refusal", usage });
  });
  const ask = anthropicStructured(keyed)!;
  const schema = { type: "object", properties: {} };
  await expect(ask(args, schema)).rejects.toThrow();
  await expect(
    ask({ ...args, model: companion.resolveModel("standard") }, schema),
  ).rejects.toThrow();
  await expect(ask({ ...args, thinking: false }, schema)).rejects.toThrow();

  expect(sent.map((b) => [b.model, (b.output_config as { effort?: string }).effort])).toEqual([
    ["claude-haiku-5-5", "low"],
    ["claude-sonnet-5-6", "low"],
    ["claude-haiku-5-5", "low"],
  ]);
  expect(sent.map((b) => b.thinking)).toEqual([undefined, undefined, { type: "disabled" }]);
});
