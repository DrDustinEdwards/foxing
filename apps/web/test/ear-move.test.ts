import { expect, it } from "vitest";
import { pickEarMove } from "../app/lib/ear-move";

it("gives the mark one of four ear moves, never the one before it", () => {
  const mark = { dataset: {} as DOMStringMap } as HTMLElement;
  const seen = new Set<string>();
  for (let visit = 0; visit < 200; visit++) {
    const last = mark.dataset.ear;
    pickEarMove(mark);
    expect(mark.dataset.ear).not.toBe(last);
    seen.add(mark.dataset.ear ?? "");
  }
  expect([...seen].sort()).toEqual(["0", "1", "2", "3"]);
});
