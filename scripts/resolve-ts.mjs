/**
 * Lets Node load the TypeScript sources as written, for the admin MCP's tests (mcp/package.json) and the explode step
 * (explode-epubs/stage2-explode.ts). The source imports siblings without an extension ("./api-client"), which the
 * bundler resolves and Node does not, so a relative import from a .ts file that names no extension is retried with ".ts".
 */
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    const fromTs = context.parentURL?.endsWith(".ts");
    if (fromTs && /^\.\.?\//.test(specifier) && !/\.[cm]?[jt]s$/.test(specifier)) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});
