import { env } from "cloudflare:test";
import { companion } from "@foxing/core";
import { afterEach, expect, it, vi } from "vitest";
import { anthropicStructured } from "~/lib/anthropic.server";

afterEach(() => vi.unstubAllGlobals());

it("holds a piece the model will not read, through the site's own caller", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({
      id: "m",
      type: "message",
      content: [],
      stop_reason: "refusal",
      usage: { input_tokens: 5, output_tokens: 1 },
    }),
  );
  const caller = anthropicStructured({ ...env, ANTHROPIC_API_KEY: "sk-test" } as unknown as Env);
  expect(await companion.screenWriting(caller, ["anything"])).toEqual({
    hold: true,
    reason: "other",
  });
});
