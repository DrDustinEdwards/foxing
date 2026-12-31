import type { RoomStatus } from "@foxing/types";
import { act } from "react";
import { expect, test, vi } from "vitest";

import { ApiError, createApiClient, path, qs } from "../src/http";
import { keys } from "../src/keys";
import { useSetBookStatus } from "../src/library";
import { useRemovePost } from "../src/read-talk";
import { useRoomDoor, useRoomStatus } from "../src/video-rooms";
import { renderHookInApp } from "./render-hook";

const client = (body: string, status = 200) =>
  createApiClient({ fetch: async () => new Response(status === 204 ? null : body, { status }) });

test("an answer that is not JSON is never taken for a saved write", async () => {
  expect(await client('{"ok":true}').post("/x")).toEqual({ ok: true });
  expect(await client("", 204).post("/x")).toEqual({});
  await expect(client("<html>Sign in to Wi-Fi</html>").post("/x")).rejects.toBeInstanceOf(ApiError);
  await expect(client('{"ok":tr').post("/x")).rejects.toBeInstanceOf(ApiError);
});

test("the first shared writing asks once, and is then sent as its writer answered", async () => {
  let agreed = false;
  const sent: string[] = [];
  const asked: boolean[] = [];
  const asking = (answer: boolean) =>
    createApiClient({
      askToShare: async (privately) => (asked.push(privately), answer),
      fetch: async (url, init) => {
        const at = String(url).replace("/api/v1", "");
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (at === "/me/share-consent") agreed = true;
        else if (!agreed && body.visibility !== "private")
          return Response.json({ code: "share_consent", detail: "Agree first." }, { status: 403 });
        else sent.push(`${at} ${JSON.stringify(body)}`);
        return Response.json({ ok: true });
      },
    });
  const no = asking(false);
  const note = { body: "Mine", visibility: "read", readId: "r1" };
  // A no keeps a note or a review for its writer; a post, or an answer to a note, is not sent at all.
  await no.post("/annotations", note);
  await no.patch("/diary/d1", { review: "Good" });
  await expect(no.post("/threads/t1/posts", { content: "Hi" })).rejects.toThrow(
    "nothing was shared",
  );
  await expect(no.post("/annotations", { ...note, parentId: "n1" })).rejects.toThrow();
  expect(asked).toEqual([true, true, false, false]);
  expect(sent.splice(0)).toEqual([
    '/annotations {"body":"Mine","visibility":"private"}',
    '/diary/d1 {"review":"Good","visibility":"private"}',
  ]);
  // Two at once ask once, and both are sent after the yes.
  const yes = asking(true);
  await Promise.all([
    yes.post("/annotations", note),
    yes.post("/threads/t1/posts", { content: "Hi" }),
  ]);
  expect(asked).toHaveLength(5);
  expect(sent).toHaveLength(2);
  // Without anyone to ask, the refusal is the server's own.
  agreed = false;
  await expect(
    createApiClient({
      fetch: async () =>
        Response.json({ code: "share_consent", detail: "Agree first." }, { status: 403 }),
    }).post("/annotations", note),
  ).rejects.toThrow("Agree first.");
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

test("a removed post leaves the thread's first page and the further ones at once", async () => {
  let removed = () => {};
  const asked: string[] = [];
  const hook = renderHookInApp(useRemovePost, {
    delete: (at: string) => {
      asked.push(at);
      return new Promise((done) => (removed = () => done({ ok: true })));
    },
  });
  const page = { posts: [{ id: "p1" }, { id: "p2" }] };
  const [first, further] = [
    [...keys.reads, "thread", "t1"],
    [...keys.reads, "thread", "t1", "more"],
  ];
  hook.queryClient.setQueryData(first, page);
  hook.queryClient.setQueryData(further, { pages: [page, page], pageParams: [0, 1] });

  let run!: Promise<unknown>;
  await act(async () => {
    run = hook.now.run({ readId: "r1", threadId: "t1", postId: "p1" });
    await Promise.resolve();
  });
  // Before the server has answered.
  expect(asked).toEqual(["/posts/p1"]);
  expect(hook.queryClient.getQueryData(first)).toEqual({ posts: [{ id: "p2" }] });
  expect(hook.queryClient.getQueryData(further)).toEqual({
    pages: [{ posts: [{ id: "p2" }] }, { posts: [{ id: "p2" }] }],
    pageParams: [0, 1],
  });
  await act(async () => {
    removed();
    await run;
  });
  hook.unmount();
});

test("a room is asked about while it can still change", () => {
  /** How long until the room is asked about again, as the query was told (false: never). In a test nothing counts the time down. */
  const every = (over: Partial<RoomStatus>, live = true) => {
    const status = { state: "early", opensAt: 0, refusal: null, ...over } as RoomStatus;
    const hook = renderHookInApp(() => useRoomStatus("m1", status, live), {
      get: async () => status,
    });
    const [query] = hook.queryClient.getQueryCache().findAll({ queryKey: [...keys.reads, "room"] });
    const { refetchInterval } = query.observers[0].options;
    hook.unmount();
    return typeof refetchInterval === "function" ? refetchInterval(query) : refetchInterval;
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
  // A leader without Plus waits for another host to open it.
  expect(
    every({ state: "waiting_for_host", refusal: { code: "plus_required", message: "" } }),
  ).toBe(15_000);
  expect(every({ refusal: { code: "forbidden", message: "No." } })).toBe(false);
});

test("the door lets a person back in after leaving, and not after being put out", async () => {
  let answer: unknown = null;
  const door = renderHookInApp(() => useRoomDoor("m1"), { post: async () => answer });
  const enter = () =>
    act(async () => {
      door.now.enter();
      await Promise.resolve();
    });
  expect(door.now.open).toBe(true);
  await enter();
  expect(door.now.call).toBeNull();
  answer = { token: "t", host: true };
  await enter();
  await vi.waitFor(() => expect(door.now.call).toEqual(answer));
  expect(door.now.host).toBeTruthy();
  act(() => door.now.onOver("left"));
  expect(door.now).toMatchObject({ call: null, open: true, over: "You left the call." });
  act(() => door.now.onOver("kicked"));
  expect(door.now).toMatchObject({ call: null, open: false });
  door.unmount();
});

test("a shelf change the phone queues answers something, so it is not taken for a failed one", async () => {
  const hook = renderHookInApp(useSetBookStatus, {}, async () => {});
  let answered: unknown;
  await act(async () => {
    answered = await hook.now.run({ bookId: "b1", status: "want" });
  });
  expect(answered).toBeDefined();
});

test("a shelf change the phone could not keep answers nothing, so it is taken for a failed one", async () => {
  const hook = renderHookInApp(useSetBookStatus, {}, async () => {
    throw new Error("The storage is full.");
  });
  let answered: unknown = "unset";
  await act(async () => {
    answered = await hook.now.run({ bookId: "b1", status: "want" });
  });
  expect(answered).toBeUndefined();
});
