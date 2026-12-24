import { describe, expect, it } from "vitest";
import { layerCounts } from "../app/lib/reader/marks";

describe("layerCounts", () => {
  it("has no layer for a read the reader is not in, or for a book nobody has marked", () => {
    expect(layerCounts([], [], false)).toEqual({ read: null, friends: 0, everyone: null });
    const popular = [{ normalizedText: "a line", count: 3, locator: null }];
    expect(layerCounts([], popular, true)).toEqual({ read: 0, friends: 0, everyone: 1 });
  });
});
