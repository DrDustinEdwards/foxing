import { describe, expect, it } from "vitest";
import { buyLinks } from "../src/config/affiliate";

describe("affiliate buyLinks", () => {
  it("orders Bookshop before Amazon, library last", () => {
    const links = buyLinks(
      {
        title: "Middlemarch",
        author: "George Eliot",
        bookshopUrl: "https://bookshop.org/book/x",
        amazonUrl: "https://www.amazon.com/dp/X",
      },
      { amazonTag: "foxing-20", bookshopId: "12345" },
    );
    expect(links.map((l) => l.retailer)).toEqual(["bookshop", "amazon", "library"]);
  });

  it("builds the Bookshop affiliate deep link from isbn13 + affiliate id", () => {
    const bookshop = buyLinks(
      { title: "X", isbn13: "9780143105428" },
      { bookshopId: "12345" },
    ).find((l) => l.retailer === "bookshop");
    expect(bookshop?.url).toBe("https://bookshop.org/a/12345/9780143105428");
  });

  it("tags a stored, a built or a search address once, in place of any tag it came with", () => {
    const urls = (book: Parameters<typeof buyLinks>[0]) =>
      buyLinks(book, { amazonTag: "foxing-20", bookshopId: "12345" }).map((l) => l.url);
    expect(
      urls({
        bookshopUrl: "https://bookshop.org/book/x?aid=9",
        amazonUrl: "https://www.amazon.com/dp/ABC123?tag=other-20",
      }),
    ).toEqual([
      "https://bookshop.org/book/x?aid=12345",
      "https://www.amazon.com/dp/ABC123?tag=foxing-20",
    ]);
    expect(urls({ isbn: "0-14-310542-8" })).toEqual([
      "https://www.amazon.com/dp/0143105428?tag=foxing-20",
    ]);
    const [bookshop, amazon] = urls({ title: "X" });
    expect(bookshop).toMatch(/keywords=X&aid=12345$/);
    expect(amazon).toMatch(/&tag=foxing-20$/);
  });

  it("falls back to search links for a classic with no stored urls (every book page has links)", () => {
    const links = buyLinks({ title: "Frankenstein", author: "Mary Shelley" }, {});
    expect(links.map((l) => l.retailer)).toEqual(["bookshop", "amazon", "library"]);
    expect(links.every((l) => l.url.includes("Frankenstein"))).toBe(true);
    // The library link is not marked sponsored.
    expect(links.find((l) => l.retailer === "library")?.sponsored).toBe(false);
  });
});
