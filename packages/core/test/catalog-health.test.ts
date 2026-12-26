import { describe, expect, it } from "vitest";
import { auditCatalog, type HealthBook } from "../src/domain/catalog-health";
import { isbn10To13, isValidIsbn10, isValidIsbn13, readIsbn } from "../src/domain/isbn";
import { toGenres } from "../src/repositories/catalog/facets";

const ORIGIN = "https://covers.example.com";

const book = (over: Partial<HealthBook>): HealthBook => ({
  id: "b",
  title: "Emma",
  author: "Jane Austen",
  slug: "emma",
  sourceType: "catalog",
  coverUrl: `${ORIGIN}/emma.jpg`,
  description: "A novel.",
  epubUrl: `${ORIGIN}/emma.epub`,
  isbn: null,
  isbn13: null,
  publicationYear: 1815,
  subjects: ["romance"],
  gutenbergId: null,
  amazonUrl: null,
  bookshopUrl: null,
  ...over,
});

const checksOf = (books: HealthBook[]) => auditCatalog(books, ORIGIN).map((f) => f.check);

describe("ISBN check digits", () => {
  it("validates check digits and converts an ISBN-10 to its ISBN-13", () => {
    expect(isValidIsbn10("0306406152")).toBe(true);
    expect(isValidIsbn10("080442957X")).toBe(true);
    expect(isValidIsbn10("0306406153")).toBe(false);
    expect(isValidIsbn13("9780306406157")).toBe(true);
    expect(isValidIsbn13("9780306406158")).toBe(false);
    expect(isbn10To13("0306406152")).toBe("9780306406157");
    expect(isbn10To13("0306406153")).toBeNull();
    // Either length, however it is spaced, read into both; a 979 one has no length of 10.
    const both = { isbn13: "9780306406157", isbn: "0306406152" };
    expect(readIsbn(" 0-306-40615-2 ")).toEqual(both);
    expect(readIsbn("978 0 306 40615 7")).toEqual(both);
    expect(readIsbn("9780804429573")).toEqual({ isbn13: "9780804429573", isbn: "080442957X" });
    expect(readIsbn("9791034567898")?.isbn).toBeNull();
    expect(readIsbn("9780306406158")).toBeNull();
    expect(readIsbn("dune 1965")).toBeNull();
  });
});

describe("auditCatalog", () => {
  it("holds catalog books to the page's fields and community books to fewer", () => {
    const bare = {
      coverUrl: null,
      description: null,
      epubUrl: null,
      publicationYear: null,
      subjects: [],
    };
    expect(checksOf([book(bare)]).sort()).toEqual([
      "missing_cover",
      "missing_description",
      "missing_epub",
      "missing_subjects",
      "missing_year",
    ]);
    expect(checksOf([book({ ...bare, sourceType: "community" })])).toEqual(["missing_cover"]);
    expect(checksOf([book({ publicationYear: null, title: "Short Fiction" })])).toEqual([]);
    expect(checksOf([book({ publicationYear: null, title: "The Iliad" })])).toEqual([]);
  });

  it("counts template filler as no description unless a generated one is stored, and a heading-only subject list as no genre", () => {
    const filler =
      "A thoughtful and enduring work by Jane Austen. Emma rewards readers who read slowly.";
    expect(
      checksOf([book({ description: filler, subjects: ["England -- Fiction"] })]).sort(),
    ).toEqual(["missing_description", "missing_subjects"]);
    expect(checksOf([book({ subjects: ["Love stories"] })])).toEqual([]);
    const empty = { description: null };
    expect(checksOf([book({ ...empty, aiDescription: "Emma Woodhouse matchmakes." })])).toEqual([]);
    expect(checksOf([book({ ...empty, aiDescription: "  " })])).toEqual(["missing_description"]);
  });

  it("flags a cover on another host, a bad ISBN, an ISBN-10 and ISBN-13 of different editions", () => {
    expect(checksOf([book({ coverUrl: "https://elsewhere.test/c.jpg" })])).toEqual([
      "cover_not_hosted",
    ]);
    expect(checksOf([book({ isbn: "0306406153" })])).toEqual(["invalid_isbn"]);
    expect(checksOf([book({ isbn: "0306406152", isbn13: "9780143105428" })])).toEqual([
      "isbn_mismatch",
    ]);
  });

  it("finds one edition under an ISBN-10 on one book and its ISBN-13 on another", () => {
    const found = auditCatalog(
      [
        book({ id: "a", title: "A", isbn: "0306406152" }),
        book({ id: "b", title: "B", isbn13: "9780306406157" }),
        book({ id: "c", title: "C", isbn13: "9780143105428" }),
      ],
      ORIGIN,
    );
    expect(
      found
        .filter((f) => f.check === "duplicate_isbn")
        .map((f) => f.bookId)
        .sort(),
    ).toEqual(["a", "b"]);
  });

  it("finds a duplicate title and author through case, accents, an article and 'Last, First'", () => {
    const found = auditCatalog(
      [
        book({ id: "a", title: "The Café & the Sea", author: "Austen, Jane" }),
        book({ id: "b", title: "cafe and the sea", author: "Jane Austen" }),
        book({ id: "c", title: "Cafe and the Sea", author: "Someone Else" }),
      ],
      ORIGIN,
    );
    expect(
      found
        .filter((f) => f.check === "duplicate_title_author")
        .map((f) => f.bookId)
        .sort(),
    ).toEqual(["a", "b"]);
  });

  it("flags a shared Gutenberg id and retailer links that are not https links to the retailer", () => {
    const found = checksOf([
      book({ id: "a", title: "A", gutenbergId: 158 }),
      book({ id: "b", title: "B", gutenbergId: 158, bookshopUrl: "http://bookshop.org/x" }),
      book({ id: "c", title: "C", amazonUrl: "https://evil.example/amazon.com" }),
      book({ id: "e", title: "E", amazonUrl: "https://amazon.evil.example/dp/X" }),
      book({ id: "f", title: "F", amazonUrl: "https://www.amazon.co.uk/dp/X" }),
      book({ id: "g", title: "G", amazonUrl: "https://amazon.com.au/dp/X" }),
      book({ id: "h", title: "H", amazonUrl: "https://www.amazon.de/dp/X" }),
      book({
        id: "d",
        title: "D",
        amazonUrl: "https://www.amazon.com/dp/X",
        bookshopUrl: "https://bookshop.org/a/1/2",
      }),
    ]);
    expect(found.filter((c) => c === "duplicate_gutenberg_id")).toHaveLength(2);
    expect(found.filter((c) => c === "bad_retailer_link")).toHaveLength(3);
  });
});

describe("toGenres", () => {
  it("keeps Foxing's genre slugs, maps Library of Congress headings onto them and drops the rest", () => {
    expect(
      toGenres([
        "Frankenstein's monster (Fictitious character) -- Fiction",
        "Gothic fiction",
        "Horror tales",
        "Science fiction",
        "Monsters -- Fiction",
      ]),
    ).toEqual(["horror", "science-fiction"]);
    expect(toGenres(["Fantasy", "fantasy", "Animals -- Juvenile fiction", "Gothic"])).toEqual([
      "fantasy",
      "children",
    ]);
    expect(toGenres(null)).toEqual([]);
  });
});
