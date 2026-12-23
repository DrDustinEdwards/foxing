import { expect, test } from "vitest";
import { redirectSystemPath } from "../app/+native-intent";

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
