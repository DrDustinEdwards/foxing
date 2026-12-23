import type { RoomStatus } from "@foxing/types";
import { beforeEach, expect, test, vi } from "vitest";

// The hooks' own logic: each write answers what it was given to do, and React's state is a plain cell.
const cells: unknown[] = [];
let cell = 0;
vi.mock("react", () => ({
  useState: (first: unknown) => {
    const at = cell++;
    if (!(at in cells)) cells[at] = first;
    return [cells[at], (next: unknown) => void (cells[at] = next)];
  },
}));
vi.mock("../src/provider", () => ({ useApi: () => ({}) }));
let answer: unknown = null;
vi.mock("../src/query", () => ({
  useClockedQuery: (_options: unknown, clock: unknown) => clock,
  useWrite: (spec: unknown) => ({ spec, run: async () => answer, fire: () => {} }),
}));

import { ApiError, createApiClient, path, qs } from "../src/http";
import { useRemovePost } from "../src/read-talk";
import { useRoomDoor as roomDoor, useRoomStatus as roomClock } from "../src/video-rooms";

beforeEach(() => void (cells.length = 0));

const client = (body: string, status = 200) =>
  createApiClient({ fetch: async () => new Response(status === 204 ? null : body, { status }) });

test("an answer that is not JSON is never taken for a saved write", async () => {
  expect(await client('{"ok":true}').post("/x")).toEqual({ ok: true });
  expect(await client("", 204).post("/x")).toEqual({});
  await expect(client("<html>Sign in to Wi-Fi</html>").post("/x")).rejects.toBeInstanceOf(ApiError);
  await expect(client('{"ok":tr').post("/x")).rejects.toBeInstanceOf(ApiError);
});

test("a small write outlives its page; a read, a file or a long write does not", async () => {
  const kept: unknown[] = [];
  const api = createApiClient({
    fetch: async (_url, init) => {
      kept.push(init?.keepalive);
      return new Response("{}");
    },
  });
  await api.get("/x");
  await api.post("/x", { a: 1 });
  await api.post("/x", { a: "b".repeat(9000) });
  await api.post("/x", new Blob(["b"]));
  expect(kept).toEqual([false, true, false, false]);
});

test("an address keeps what it is given in one segment, and leaves out what is empty", () => {
  expect(path`/reads/${"a/b?c"}/join`).toBe("/reads/a%2Fb%3Fc/join");
  expect(qs({ q: "", on: false, page: 0, tag: "a b" })).toBe("?page=0&tag=a%20b");
});

test("a removed post leaves the thread's first page and the further ones", () => {
  type Patch = { apply?: unknown; update?: unknown };
  const { spec } = useRemovePost() as unknown as {
    spec: { optimistic: (v: { postId: string }) => Patch[] };
  };
  const [patch] = spec.optimistic({ postId: "p1" });
  const change = Object.values(patch).find((v) => typeof v === "function") as (
    d: unknown,
  ) => unknown;
  const page = { posts: [{ id: "p1" }, { id: "p2" }] };
  expect(change(page)).toEqual({ posts: [{ id: "p2" }] });
  expect(change({ pages: [page, page], pageParams: [0, 1] })).toEqual({
    pages: [{ posts: [{ id: "p2" }] }, { posts: [{ id: "p2" }] }],
    pageParams: [0, 1],
  });
});

test("a room is asked about while it can still change", () => {
  const every = (over: Partial<RoomStatus>, live = true) => {
    const clock = roomClock("m1", undefined, live) as unknown as (q: object) => number | false;
    return clock({ state: { data: { state: "early", opensAt: 0, refusal: null, ...over } } });
  };
  const inMs = (ms: number) => ({ opensAt: Date.now() + ms });
  expect(every(inMs(5 * 3_600_000))).toBe(3_600_000);
  expect(every(inMs(600_000))).toBeGreaterThan(590_000);
  expect(every(inMs(1000))).toBe(15_000);
  expect(every({ state: "waiting_for_host" })).toBe(15_000);
  expect(every({ state: "open" }, false)).toBe(false);
  expect(every({ state: "ended" })).toBe(false);
  // A place may come free in a full room; a person who may not come in stays out.
  expect(every({ state: "open", refusal: { code: "conflict", message: "Full." } })).toBe(15_000);
  expect(every({ refusal: { code: "forbidden", message: "No." } })).toBe(false);
});

test("the door lets a person back in after leaving, and not after being put out", async () => {
  const door = () => {
    cell = 0;
    return roomDoor("m1");
  };
  expect(door().open).toBe(true);
  door().enter();
  await Promise.resolve();
  expect(door().call).toBeNull();
  answer = { token: "t", host: true };
  door().enter();
  await Promise.resolve();
  expect(door().call).toEqual(answer);
  expect(door().host).toBeTruthy();
  door().onOver("left");
  expect(door()).toMatchObject({ call: null, open: true, over: "You left the call." });
  door().onOver("kicked");
  expect(door()).toMatchObject({ call: null, open: false });
});
