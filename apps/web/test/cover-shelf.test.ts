import { describe, expect, it } from "vitest";
import { shelfBooks } from "../app/components/cover-shelf";

const book = (slug: string, author: string) => ({ slug, title: slug, author, coverUrl: null });

describe("shelfBooks", () => {
  it("shows one book by each author before a second by any, and puts books a row above showed last", () => {
    const shown = new Set<string>();
    const first = shelfBooks(
      [book("a1", "Ann"), book("a2", "Ann"), book("b1", "Bo"), book("a1", "Ann")],
      shown,
    );
    expect(first.map((b) => b.slug)).toEqual(["a1", "b1", "a2"]);

    const second = shelfBooks(
      [book("a1", "Ann"), book("c1", "Cy"), book("c2", "Cy"), book("b1", "Bo")],
      shown,
    );
    // The unseen books lead; a1 and b1 only fill the row after them.
    expect(second.map((b) => b.slug)).toEqual(["c1", "c2", "a1", "b1"]);
  });

  it("puts a book with a cover before one without", () => {
    const row = shelfBooks([book("bare", "Ann"), { ...book("drawn", "Bo"), coverUrl: "/c.jpg" }]);
    expect(row.map((b) => b.slug)).toEqual(["drawn", "bare"]);
  });

  it("puts an unseen book without a cover before a seen book with one", () => {
    const seen = { ...book("seen", "Ann"), coverUrl: "/c.jpg" };
    const shown = new Set<string>();
    shelfBooks([seen], shown);
    expect(shelfBooks([seen, book("new", "Bo")], shown).map((b) => b.slug)).toEqual([
      "new",
      "seen",
    ]);
  });

  it("keeps a row to six books", () => {
    const many = Array.from({ length: 9 }, (_, i) => book(`s${i}`, `Author ${i}`));
    expect(shelfBooks(many)).toHaveLength(6);
  });
});
