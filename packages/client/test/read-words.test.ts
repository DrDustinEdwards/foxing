import type { ClubHandover } from "@foxing/types";
import { expect, it } from "vitest";
import { endsWithAccount } from "../src/read-words";

it("says what a finished read's readers get back when it goes with its leader's account", () => {
  const club = { outcome: "keep", candidates: [], refundCents: 2000 } as unknown as ClubHandover;
  expect(endsWithAccount(club, null)).toBe(
    "It is finished, and it goes with your account. Its readers are given back $20.00.",
  );
  expect(endsWithAccount(club, "ann")).toBeNull();
});
