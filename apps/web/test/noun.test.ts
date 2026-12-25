import { describe, expect, it } from "vitest";
import { noun } from "../app/components/ui";

describe("a counted thing's name", () => {
  it("is singular for one and plural for the rest", () => {
    expect(noun(1, "highlight")).toBe("highlight");
    expect(noun(0, "highlight")).toBe("highlights");
    expect(noun(2, "book")).toBe("books");
  });
});
