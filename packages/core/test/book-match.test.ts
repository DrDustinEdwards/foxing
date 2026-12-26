import { describe, expect, it } from "vitest";
import { matchBook } from "../src/domain/book-match";

const books = [
  { title: "Pride and Prejudice", author: "Jane Austen" },
  { title: "Emma", author: "Jane Austen" },
  { title: "Frankenstein; Or, The Modern Prometheus", author: "Mary Wollstonecraft Shelley" },
  { title: "Les Misérables", author: "Victor Hugo" },
];
const found = (title: string, author: string) => matchBook({ title, author }, books)?.title ?? null;

describe("matchBook", () => {
  it("finds a store's listing whatever the store adds to the title", () => {
    expect(found("Pride and Prejudice (Penguin Classics)", "Jane Austen")).toBe(
      "Pride and Prejudice",
    );
    expect(found("Emma: A Novel", "Austen, Jane")).toBe("Emma");
    expect(found("Frankenstein", "Mary Shelley")).toBe("Frankenstein; Or, The Modern Prometheus");
    expect(found("LES MISERABLES", "Victor Hugo")).toBe("Les Misérables");
  });

  it("does not take another book for it", () => {
    expect(found("Emma", "Emma Donoghue")).toBeNull();
    expect(found("Pride", "Jane Austen")).toBeNull();
    expect(found("Emma", "")).toBeNull();
    expect(found("...", "Jane Austen")).toBeNull();
  });
});
