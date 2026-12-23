import { streamFailure } from "@foxing/client";
import { expect, it } from "vitest";

it("a reply the AI would not give is its own failure, apart from one that broke off", () => {
  expect(streamFailure("refused", "The AI would not answer that.")).toMatchObject({
    status: 422,
    code: "ai_refused",
    message: "The AI would not answer that.",
  });
  expect(streamFailure("error", "x")).toMatchObject({ status: 502, code: "companion" });
});
