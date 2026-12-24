import { defineConfig } from "oxfmt";
import { format } from "@dustinedwards/devkit/oxfmt";

export default defineConfig({
  ...format,
  ignorePatterns: [
    ...(format.ignorePatterns ?? []),
    // An applied migration is kept byte for byte (migrations-manifest.json).
    "packages/core/migrations/",
  ],
});
