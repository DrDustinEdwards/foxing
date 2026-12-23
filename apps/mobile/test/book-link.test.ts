import { expect, test, vi } from "vitest";
import { titleFromBookUrl } from "../lib/find-book";

vi.mock("@/lib/api", () => ({ api: {} }));

test.each([
  ["https://www.amazon.com/Moby-Dick-Whale/dp/0142437247/ref=sr_1_1", "Moby Dick Whale"],
  ["goodreads.com/book/show/153747-moby-dick", "moby dick"],
  ["https://example.org/books/Les%20Mis%C3%A9rables.html", "Les Misérables"],
  ["https://www.amazon.com/dp/0142437247", null],
  ["not a link", null],
])("the title in %s", (link, title) => {
  expect(titleFromBookUrl(link)).toBe(title);
});
