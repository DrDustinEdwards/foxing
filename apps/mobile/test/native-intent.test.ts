import { expect, test } from "vitest";
import { redirectSystemPath } from "../app/+native-intent";
import { openedBook, setOpenedBook } from "../lib/opened-book";

test.each([
  [
    "https://foxing.app/read/emma?read=r1&chapter=c1",
    "https://foxing.app/reader/emma?read=r1&chapter=c1",
  ],
  ["/reads/emma-in-may/t/t1", "/reads/thread/t1"],
  ["/reads/emma-in-may/chapters/c1", "/reads/emma-in-may/chapters/c1"],
  ["https://foxing.app/join/ABC", "https://foxing.app/join/ABC"],
])("a link to %s opens %s", (path, screen) => {
  expect(redirectSystemPath({ path, initial: true })).toBe(screen);
});

test.each([
  "content://com.android.providers.downloads.documents/document/42",
  "file:///private/var/mobile/Containers/Data/Application/X/Documents/Inbox/emma.epub",
])("a book opened from another app waits for the reader: %s", (path) => {
  setOpenedBook(null);
  expect(redirectSystemPath({ path, initial: true })).toBe("/open-book");
  expect(openedBook()).toBe(path);
});

test("a link never names a file on the phone", () => {
  setOpenedBook(null);
  for (const path of [
    "file:///data/data/com.foxing.app/files/x",
    "foxing://open-book?file=content://x/1",
    "https://foxing.app/open-book",
  ])
    expect(redirectSystemPath({ path, initial: false })).toBe(path);
  expect(openedBook()).toBeNull();
});
