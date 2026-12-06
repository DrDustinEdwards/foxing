// The edges of the offline sync protocol's pure core, resolveSyncOp, that the API tests in
// apps/web/test/sync.integration.test.ts do not reach: an equal timestamp, upsert-recovery
// when a create op was lost, and the append-only rules for sessions.
import { describe, expect, it } from "vitest";
import { resolveSyncOp } from "../src/domain/sync";
import { syncPayloadSchemas } from "../src/validators/sync";

const existingAt = (ms: number) => ({ updatedAt: ms });

describe("resolveSyncOp - update (row-level LWW)", () => {
  it("applies when the op is exactly as new (>=)", () => {
    expect(resolveSyncOp(existingAt(200), { verb: "update", clientTs: 200 })).toEqual({
      action: "update",
    });
  });
  it("drops an update older than the row (stale), so a late device never overwrites a newer edit", () => {
    expect(resolveSyncOp(existingAt(200), { verb: "update", clientTs: 199 })).toEqual({
      action: "noop",
      reason: "stale",
    });
  });
  it("upsert-recovers: an update for a missing row inserts it (create op was lost)", () => {
    expect(resolveSyncOp(null, { verb: "update", clientTs: 200 })).toEqual({ action: "insert" });
  });
});

describe("resolveSyncOp - delete idempotency", () => {
  it("deletes an existing row", () => {
    expect(resolveSyncOp(existingAt(10), { verb: "delete", clientTs: 20 })).toEqual({
      action: "delete",
    });
  });
});

describe("resolveSyncOp - append-only (sessions)", () => {
  const appendOnly = { appendOnly: true };
  it("re-creating the same session id is an idempotent no-op", () => {
    expect(resolveSyncOp(existingAt(5), { verb: "create", clientTs: 9 }, appendOnly)).toEqual({
      action: "noop",
      reason: "replay",
    });
  });
  it("never deletes a session (append-only)", () => {
    expect(resolveSyncOp(existingAt(5), { verb: "delete", clientTs: 9 }, appendOnly)).toEqual({
      action: "noop",
      reason: "append_only",
    });
  });
});

describe("annotation sync payload", () => {
  it("never carries a club id, a parent or a comment type", () => {
    const parsed = syncPayloadSchemas.annotation.parse({
      bookId: "b1",
      type: "highlight",
      color: "yellow",
      clubId: "someone-elses-club",
      parentId: "a1",
      normalizedText: "faked",
    });
    expect(parsed).not.toHaveProperty("clubId");
    expect(parsed).not.toHaveProperty("parentId");
    expect(parsed).not.toHaveProperty("normalizedText");
    expect(syncPayloadSchemas.annotation.safeParse({ type: "comment" }).success).toBe(false);
  });
});
