import { describe, expect, it } from "vitest";
import { isValidUsername } from "../../client/src/username";
import { username } from "../src/validators/profile";

// The forms on web and mobile check the client's rule; the server enforces the validator. They must agree.
describe("username rule", () => {
  const samples = [
    "abc",
    "ab",
    "a".repeat(30),
    "a".repeat(31),
    "_leading",
    "trailing_",
    "___",
    "with-dash",
    "dash-",
    "-dash",
    "Mixed_Case",
    "  spaced  ",
    "has space",
    "dot.name",
    "émile",
    "name123",
    "",
  ];
  for (const s of samples) {
    it(`agrees on ${JSON.stringify(s)}`, () => {
      expect(isValidUsername(s)).toBe(username.safeParse(s).success);
    });
  }
});
