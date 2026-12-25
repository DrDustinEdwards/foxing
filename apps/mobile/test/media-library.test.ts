import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";

// The root of expo-media-library still exports the old functions, each of which throws when called. The compiler
// only marks them deprecated, so this reads the installed package for their names.
const library = dirname(createRequire(import.meta.url).resolve("expo-media-library/package.json"));
const throwing = Array.from(
  readFileSync(join(library, "src/legacyWarnings.ts"), "utf8").matchAll(
    /export (?:async )?function (\w+)/g,
  ),
  (match) => match[1],
);

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sources(join(dir, entry.name)) : [join(dir, entry.name)],
  );

test("no screen calls a media library function that throws", () => {
  expect(throwing).toContain("saveToLibraryAsync");
  const root = join(import.meta.dirname, "..");
  const calls = ["app", "components", "lib"]
    .flatMap((dir) => sources(join(root, dir)))
    .flatMap((file) =>
      throwing.filter((name) => readFileSync(file, "utf8").includes(`MediaLibrary.${name}(`)),
    );
  expect(calls).toEqual([]);
});
