import { defineConfig } from "vitest/config";

// `@/` is the app's own folder, as tsconfig.json tells the compiler: a test imports a module by the name the app uses.
export default defineConfig({ resolve: { alias: { "@": import.meta.dirname } } });
