import { beforeEach, expect, test, vi } from "vitest";

const kept = new Map<string, string>();
const reported = vi.fn();
const alert = vi.fn();
let broken = false;
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => {
      if (broken) throw new Error("storage");
      return kept.get(key) ?? null;
    },
    setItem: async (key: string, value: string) => void kept.set(key, value),
    removeItem: async (key: string) => void kept.delete(key),
  },
}));
vi.mock("@sentry/react-native", () => ({ captureException: reported, captureMessage: reported }));
vi.mock("expo", () => ({ uuid: { v4: () => crypto.randomUUID() } }));
vi.mock("react-native", () => ({ Alert: { alert } }));

const { enqueue, flush, shareAgain } = await import("../lib/sync-queue");

type Sent = { id: string; verb: string };
type Result = {
  status: string;
  retry?: boolean;
  error?: string;
  reason?: string;
  keptPrivate?: string;
};
const KEY = "reader.u1.sync_queue";
const queue = () => (JSON.parse(kept.get(KEY) ?? "[]") as Sent[]).map((op) => [op.id, op.verb]);
const note = (id: string, verb: "create" | "delete") =>
  enqueue(KEY, { id, resource: "annotation", verb });
/** A server that answers each op by `answer`, and does `during` while the batch is on its way. */
const server =
  (answer: (op: Sent) => Result, during?: () => Promise<unknown>) =>
  async (_path: string, init: RequestInit) => {
    const { ops } = JSON.parse(init.body as string) as { ops: Sent[] };
    await during?.();
    return Response.json({ results: ops.map((op) => ({ id: op.id, ...answer(op) })) });
  };
const applied = () => ({ status: "applied" });

beforeEach(() => {
  kept.clear();
  reported.mockClear();
  alert.mockClear();
  broken = false;
});

test("a delete queued while its note is being sent is sent too", async () => {
  await note("n1", "create");
  const seen: string[] = [];
  let queued = false;
  const result = await flush(
    KEY,
    server(
      (op) => (seen.push(op.verb), applied()),
      async () => {
        if (!queued) await note("n1", "delete");
        queued = true;
      },
    ),
  );
  expect(seen).toEqual(["create", "delete"]);
  expect(result.answered).toBe(2);
  expect(queue()).toEqual([]);
});

test("an op to be tried again stays, with the later ones on its row", async () => {
  await note("n1", "create");
  await note("n2", "create");
  await note("n1", "delete");
  await flush(
    KEY,
    server((op) =>
      op.id === "n1" && op.verb === "create"
        ? { status: "skipped", error: "apply_failed", retry: true }
        : applied(),
    ),
  );
  expect(queue()).toEqual([
    ["n1", "create"],
    ["n1", "delete"],
  ]);
});

test("a delete the server passed over, for a later change made elsewhere, is counted", async () => {
  await note("n1", "delete");
  await note("n2", "delete");
  const result = await flush(
    KEY,
    server((op) => (op.id === "n1" ? { status: "skipped", reason: "stale" } : applied())),
  );
  expect(result).toMatchObject({ answered: 2, notDeleted: 1 });
});

test("a note kept private comes back with why, so that it can be sent again once its writer agrees", async () => {
  const payload = { visibility: "read", readId: "r1" };
  await enqueue(KEY, { id: "n1", resource: "annotation", verb: "create", payload });
  const result = await flush(
    KEY,
    server(() => ({ status: "applied", keptPrivate: "not_agreed" })),
  );
  expect(result.keptPrivate).toMatchObject([{ why: "not_agreed", op: { id: "n1", payload } }]);
});

test("a note deleted since it was kept private is not shared again", async () => {
  const kept = (op: Sent) =>
    op.verb === "create" ? { status: "applied", keptPrivate: "not_agreed" } : applied();
  for (const id of ["d1", "d2", "d3"]) await note(id, "create");
  await note("d1", "delete");
  const { keptPrivate } = await flush(KEY, server(kept));
  expect(keptPrivate.map((k) => k.op.id)).toEqual(["d2", "d3"]);
  // Deleted while the reader was being asked.
  await note("d2", "delete");
  const ops = keptPrivate.map((k) => k.op);
  await shareAgain(KEY, ops);
  expect(queue()).toEqual([
    ["d2", "delete"],
    ["d3", "update"],
  ]);
  await flush(KEY, server(applied));
  await shareAgain(KEY, ops);
  expect(queue()).toEqual([["d3", "update"]]);
});

test("a refused op leaves the queue and is reported without what it said", async () => {
  await enqueue(KEY, { resource: "annotation", verb: "create", payload: { body: "my secret" } });
  const refused = server(() => ({ status: "skipped", error: "invalid_payload" }));
  expect((await flush(KEY, refused)).answered).toBe(1);
  expect(queue()).toEqual([]);
  expect(reported).toHaveBeenCalledWith(
    "sync op refused: annotation create invalid_payload",
    "error",
  );
});

test("a batch refused whole stays; only a refusal that will not pass is reported", async () => {
  await note("n1", "create");
  await flush(KEY, async () => new Response(null, { status: 401 }));
  expect(reported).not.toHaveBeenCalled();
  await flush(KEY, async () => new Response(null, { status: 413 }));
  expect(reported).toHaveBeenCalledTimes(1);
  expect(queue()).toHaveLength(1);
});

test("a queue that cannot be read is never written over; a broken one is said to be lost", async () => {
  await note("n1", "create");
  broken = true;
  await expect(note("n2", "create")).rejects.toThrow("storage");
  broken = false;
  expect(queue()).toHaveLength(1);
  kept.set(KEY, "{not json");
  await note("n3", "create");
  expect(alert).toHaveBeenCalledTimes(1);
  expect(queue()).toEqual([["n3", "create"]]);
});

test("a queue is not sent once another reader has signed in", async () => {
  await note("n1", "create");
  const send = vi.fn(server(applied));
  await flush(KEY, send, () => false);
  expect(send).not.toHaveBeenCalled();
  expect(queue()).toEqual([["n1", "create"]]);
});
