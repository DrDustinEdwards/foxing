import type * as W from "@foxing/types";
import { describe, expect, it } from "vitest";
import { bookPath } from "../lib/book-path";
import { passageNotes } from "../lib/passage-notes";

describe("where a book and its notes show", () => {
  it("opens a writer's release, or a book whose text is here, in the reader", () => {
    expect(bookPath({ id: "b1", slug: "emma" })).toBe("/book/emma");
    expect(bookPath({ id: "b1", slug: "r_abc" })).toBe("/reader/b1");
    expect(bookPath({ id: "b1", slug: "emma", readable: true })).toBe("/reader/b1");
  });

  it("shows close friends' notes with no read, and the group's only with one", () => {
    const note = (id: string, readId: string | null) =>
      ({ id, readId, parentId: null, locator: {}, body: "x" }) as W.ReadNote;
    const layers = {
      mine: [note("mine", "r1"), note("elsewhere", "r2")],
      leader: [note("leader", "r1")],
      group: [note("group", "r1")],
      friends: [note("friend", null)],
    } as unknown as W.BookNotes;
    expect(passageNotes(layers, null).map((n) => n.id)).toEqual(["friend"]);
    expect(passageNotes(layers, "r1").map((n) => n.id)).toEqual([
      "leader",
      "group",
      "mine",
      "friend",
    ]);
  });
});
