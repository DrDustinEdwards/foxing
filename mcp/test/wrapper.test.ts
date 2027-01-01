/**
 * The no-second-path guarantees, read from the files themselves:
 * - the Worker's bindings are exactly the allowlist (no D1, no R2 bucket of Foxing's, no Stripe, and no
 *   binding that reaches Foxing's data; FOXING is the only service binding),
 * - nothing in src/ imports Foxing's app or packages, so the admin API is the
 *   only way in.
 *
 * The door (audience, administrator, scope list, rate limit) is site-runtime's adminMcpWorker, tested there.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { URL } from "node:url";

import { GENRES as API_GENRES } from "../../packages/types/src/catalog.ts";
import { GENRES } from "../src/tools-catalog.ts";

const config = JSON.parse(
  readFileSync(new URL("../wrangler.jsonc.example", import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, ""),
);

describe("bindings", () => {
  test("are exactly the allowlist", () => {
    // Every top-level key, so a binding of any kind not listed here fails, one Cloudflare adds later included.
    assert.deepEqual(Object.keys(config).sort(), [
      "$schema",
      "compatibility_date",
      "compatibility_flags",
      "durable_objects",
      "kv_namespaces",
      "main",
      "migrations",
      "minify",
      "name",
      "observability",
      "r2_buckets",
      "routes",
      "services",
      "triggers",
      "upload_source_maps",
      "vars",
      "workers_dev",
    ]);
    assert.deepEqual(config.services, [{ binding: "FOXING", service: "foxing" }]);
    // The one bucket is this server's own copy of its tool-call log (L6), never one of Foxing's.
    assert.deepEqual(config.r2_buckets, [
      { binding: "AUDIT_BUCKET", bucket_name: "foxing-admin-mcp-tool-calls" },
    ]);
    assert.deepEqual(
      config.kv_namespaces.map((k: { binding: string }) => k.binding),
      ["OAUTH_KV"],
    );
    assert.deepEqual(config.durable_objects.bindings.map((b: { name: string }) => b.name).sort(), [
      "MCP_RATE_LIMIT",
      "TOOL_CALL_LOG",
    ]);
  });

  test("no var or secret name mentions Stripe", () => {
    const text = readFileSync(new URL("../wrangler.jsonc.example", import.meta.url), "utf8");
    assert.doesNotMatch(Object.keys(config.vars).join(" "), /STRIPE/i);
    assert.doesNotMatch(text.replace(/\/\/.*$/gm, ""), /STRIPE/i);
  });
});

test("the genres foxing_edit_book takes are the ones the admin API takes", () => {
  assert.deepEqual(
    GENRES,
    API_GENRES.map((g) => g.slug),
  );
});

describe("imports", () => {
  test("src/ reaches nothing outside mcp/: no @foxing package, no ../../ path", () => {
    const dir = new URL("../src/", import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
    assert.ok(files.length >= 6, `read ${files.length} source files`);
    let read = 0;
    for (const file of files) {
      const source = readFileSync(new URL(file, dir), "utf8");
      // from "x", a bare import "x", and a dynamic import("x").
      const specifiers = [
        ...source.matchAll(/(?:\bfrom\s+|\bimport\s*\(?\s*)["']([^"']+)["']/g),
      ].map((m) => m[1]);
      read += specifiers.length;
      for (const spec of specifiers) {
        assert.ok(!spec.startsWith("@foxing/"), `${file} imports ${spec}`);
        assert.ok(!spec.startsWith("../"), `${file} imports ${spec}`);
      }
    }
    // Pair the check with what it read, so "no violations" cannot mean "nothing read".
    assert.ok(read >= 20, `read only ${read} import specifiers`);
  });
});
