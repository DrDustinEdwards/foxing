import { expect, test, vi } from "vitest";

let books: { title: string; author: string }[] = [];
vi.mock("@/lib/api", () => ({ api: { get: async () => ({ books }) } }));
const { findCatalogBooks } = await import("../lib/find-book");
const find = async (title: string, author: string | null = null) =>
  (await findCatalogBooks(title, author))[0]?.title ?? null;

test("a title finds its own book, never one that only begins the same way", async () => {
  books = [
    { title: "Dune Messiah", author: "Frank Herbert" },
    { title: "Dune", author: "Frank Herbert" },
    { title: "Italian Hours", author: "Henry James" },
    { title: "Frankenstein; Or, The Modern Prometheus", author: "Mary Shelley" },
  ];
  expect(await find("Dune (Dune, #1)", "Frank Herbert")).toBe("Dune");
  expect(await find("It")).toBeNull();
  expect(await find("Frankenstein", "Mary Shelley")).toBe(books[3]!.title);
  expect(await find("Dune", "Mary Shelley")).toBeNull();
});

test("accents and other scripts are read as letters", async () => {
  books = [
    { title: "Les Miserables", author: "Victor Hugo" },
    { title: "\u0412\u043e\u0439\u043d\u0430 \u0438 \u043c\u0438\u0440", author: "Leo Tolstoy" },
  ];
  expect(await find("Les Mis\u00e9rables", "Victor Hugo")).toBe("Les Miserables");
  expect(await find("\u0432\u043e\u0439\u043d\u0430 \u0438 \u043c\u0438\u0440")).toBe(
    books[1]!.title,
  );
});

test("a title several books share is answered with all of them", async () => {
  books = [
    { title: "Poems", author: "Emily Dickinson" },
    { title: "Poems", author: "John Keats" },
  ];
  expect(await findCatalogBooks("Poems", null)).toEqual(books);
});
