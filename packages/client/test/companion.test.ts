import { act } from "react";
import { beforeEach, expect, test, vi } from "vitest";

let agreed = false;
let posts = 0;
let whole = true;
let agree: () => void = () => {};
const streams: unknown[] = [];
const api = {
  post: () => {
    posts++;
    return new Promise<void>((resolve) => (agree = resolve)).then(() => void (agreed = true));
  },
  stream: async (_path: string, req: unknown, on: (event: string, data: string) => void) => {
    if (!agreed) throw new ApiError(403, "ai_consent", "Agree first.");
    streams.push(req);
    on("delta", "An answer.");
    if (whole) on("done", "{}");
  },
};
vi.mock("../src/provider", () => ({ useApi: () => api }));

import { useCompanion } from "../src/companion";
import { ApiError } from "../src/http";
import { renderHook } from "./render-hook";

const ask = { action: "chat", bookId: "b1", message: "Who is she?" } as const;

/** The companion after a request was stopped to ask for the reader's agreement. */
async function stopped() {
  const hook = renderHook(useCompanion);
  await act(async () => expect(await hook.now.run(ask)).toBeNull());
  expect(hook.now.consentRequired).toBe(true);
  return hook;
}

beforeEach(() => {
  streams.length = 0;
  agreed = false;
  posts = 0;
  whole = true;
});

test("agreeing runs the request it interrupted and hands back its answer", async () => {
  const hook = await stopped();
  let answer: Promise<string | null> | undefined;
  await act(async () => void (answer = hook.now.consent()));
  expect(hook.now.pending).toBe(true);
  await act(async () => agree());
  expect(await answer).toBe("An answer.");
  expect(streams).toEqual([ask]);
  expect(hook.now.pending).toBe(false);
});

test("a sheet closed while agreeing asks nothing", async () => {
  const hook = await stopped();
  let answer: Promise<string | null> | undefined;
  await act(async () => void (answer = hook.now.consent()));
  await act(async () => hook.now.reset());
  await act(async () => agree());
  expect(await answer).toBeNull();
  expect(streams).toEqual([]);
  expect(hook.now.pending).toBe(false);
});

test("a second tap on agree asks nothing more", async () => {
  const hook = await stopped();
  let first: Promise<string | null> | undefined;
  await act(async () => void (first = hook.now.consent()));
  await act(async () => expect(await hook.now.consent()).toBeNull());
  await act(async () => agree());
  expect(await first).toBe("An answer.");
  expect(posts).toBe(1);
  expect(streams).toEqual([ask]);
});

test("an answer cut off on its way is an error, not an answer", async () => {
  agreed = true;
  whole = false;
  const hook = renderHook(useCompanion);
  await act(async () => expect(await hook.now.run(ask)).toBeNull());
  expect(hook.now.error).toBeTruthy();
});

test("a screen closed while agreeing asks nothing", async () => {
  const hook = await stopped();
  const consent = hook.now.consent;
  let answer: Promise<string | null> | undefined;
  await act(async () => void (answer = consent()));
  hook.unmount();
  await act(async () => agree());
  expect(await answer).toBeNull();
  expect(streams).toEqual([]);
});
