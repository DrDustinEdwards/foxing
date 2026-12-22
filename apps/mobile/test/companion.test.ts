import { beforeEach, expect, test, vi } from "vitest";

// The hook's own logic, with React's hooks as plain cells: no renderer is needed to see what it asks the server.
const state = new Map<number, unknown>();
let cell = 0;
vi.mock("react", () => ({
  useState: (first: unknown) => {
    const at = cell++;
    if (!state.has(at)) state.set(at, first);
    return [state.get(at), (next: unknown) => void state.set(at, next)];
  },
  useRef: (first: unknown) => {
    const at = cell++;
    if (!state.has(at)) state.set(at, { current: first });
    return state.get(at);
  },
  useCallback: (fn: unknown) => fn,
}));

let agreed = false;
let posts = 0;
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
  },
};
vi.mock("../../../packages/client/src/provider", () => ({ useApi: () => api }));

import { useCompanion as companion } from "../../../packages/client/src/companion";
import { ApiError } from "../../../packages/client/src/http";

const render = () => {
  cell = 0;
  return companion();
};
const ask = { action: "chat", bookId: "b1", message: "Who is she?" } as const;

beforeEach(() => {
  state.clear();
  streams.length = 0;
  agreed = false;
  posts = 0;
});

test("agreeing runs the request it interrupted and hands back its answer", async () => {
  expect(await render().run(ask)).toBeNull();
  expect(render().consentRequired).toBe(true);
  const answer = render().consent();
  expect(render().pending).toBe(true);
  agree();
  expect(await answer).toBe("An answer.");
  expect(streams).toEqual([ask]);
  expect(render().pending).toBe(false);
});

test("a sheet closed while agreeing asks nothing", async () => {
  await render().run(ask);
  const answer = render().consent();
  render().reset();
  agree();
  expect(await answer).toBeNull();
  expect(streams).toEqual([]);
  expect(render().pending).toBe(false);
});

test("a second tap on agree asks nothing more", async () => {
  await render().run(ask);
  const first = render().consent();
  expect(await render().consent()).toBeNull();
  agree();
  expect(await first).toBe("An answer.");
  expect(posts).toBe(1);
  expect(streams).toEqual([ask]);
});
