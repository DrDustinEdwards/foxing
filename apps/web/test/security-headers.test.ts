// What the live check (site-runtime-security) cannot reach: the reader's own policy at /read/:slug, the video room's permissions,
// and a book's files: a script served so that it cannot run, how long each is stored, and an upload's or a release's refused to
// whoever may not open it. The real Worker entry, root Layout, server entry and reader route (test/server-build.stub.ts), graded by
// the shared check.
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { checkSecurityHeaders, failures } from "@dustinedwards/site-runtime/check";
import { buildSecurityHeaders } from "@dustinedwards/site-runtime/headers";
import { foxing } from "@dustinedwards/site-runtime/sites";
import { describe, expect, it } from "vitest";
import { ROOM_PAGE_HEADERS } from "../app/lib/video-room.server";
import worker from "../workers/app";
import { withSecurityHeaders } from "../workers/security-headers";
import { seedBook } from "./test-api";

const ORIGIN = "https://foxing.test";

async function fetchPath(path: string, init?: RequestInit) {
  const ctx = createExecutionContext();
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, init), env as never, ctx);
  const body = await response.text();
  await waitOnExecutionContext(ctx);
  return { response, body };
}

// The registry's set, but for the one feature the Worker opens until the registry does too (header-set.ts).
const registry = buildSecurityHeaders({ site: foxing });
const standard = {
  ...registry,
  "Permissions-Policy": registry["Permissions-Policy"]!.replace(
    "clipboard-write=()",
    "clipboard-write=(self)",
  ),
};

/** The check's failures for these headers, by name. Empty is a pass. */
function failed(headers: Headers, options: { inlineStyles?: boolean } = {}): string[] {
  return failures(checkSecurityHeaders(headers, { site: "foxing", standard, ...options })).map(
    (r) => `${r.name}: ${r.detail}`,
  );
}

function nonceOf(policy: string): string | undefined {
  return /'nonce-([^']+)'/.exec(policy)?.[1];
}

/** Every <script> the document has, with its nonce and whether it runs (JSON-LD does not). */
function scripts(html: string) {
  return [...html.matchAll(/<script\b([^>]*)>/g)].map(([, attrs = ""]) => ({
    nonce: /\snonce="([^"]*)"/.exec(attrs)?.[1],
    executable: !/type="application\/ld\+json"/.test(attrs),
  }));
}

describe("security headers the live check cannot reach", () => {
  it("a video room's page alone may use the camera, the microphone and the video service", () => {
    const page = (path: string, headers: Record<string, string> = {}) =>
      withSecurityHeaders(
        new Response("<!doctype html>", { headers: { "Content-Type": "text/html", ...headers } }),
        new Request(`${ORIGIN}${path}`),
      ).headers;
    const directive = (headers: Headers, name: string) =>
      (headers.get("Content-Security-Policy") ?? "").split("; ").find((d) => d.startsWith(name));

    const room = page("/reads/night-readers/meetings/m1/room", ROOM_PAGE_HEADERS);
    expect(directive(room, "connect-src ")).toBe(
      "connect-src 'self' https://api.realtime.cloudflare.com wss://api.realtime.cloudflare.com",
    );
    expect(directive(room, "worker-src ")).toBe("worker-src 'self' blob:");
    expect(room.get("Permissions-Policy")).toMatch(/camera=\(self\)/);
    expect(room.get("Permissions-Policy")).toMatch(/microphone=\(self\)/);
    expect(room.get("Permissions-Policy")).toMatch(/display-capture=\(\)/);
    // The shared check knows Foxing as a site that denies both everywhere (site-runtime's registry, ./sites `foxing`). This page
    // is the one place that differs, and in nothing else; the registry should come to name it.
    expect(failed(room)).toEqual([expect.stringMatching(/: allows camera, microphone; got /)]);

    const other = page("/reads/night-readers");
    expect(directive(other, "connect-src ")).toBe("connect-src 'self'");
    expect(directive(other, "worker-src ")).toBeUndefined();
    expect(other.get("Permissions-Policy")).toMatch(/camera=\(\)/);
    expect(other.get("Permissions-Policy")).toMatch(/microphone=\(\)/);
    expect(other.get("Permissions-Policy")).toMatch(/clipboard-write=\(self\)/);
    expect(failed(other)).toEqual([]);
  });

  it("the reader passes the check: blob: frames and base-uri 'self', scripts still nonce-only", async () => {
    await seedBook("some-book", { slug: "some-book", epubUrl: "https://epub.test/some-book" });
    expect((await fetchPath("/read/no-such-book")).response.status).toBe(404);
    const { response, body } = await fetchPath("/read/some-book");
    expect(response.status).toBe(200);
    // Only the reader keeps 'unsafe-inline' on style-src: Readium styles the book it renders inline.
    expect(failed(response.headers, { inlineStyles: true })).toEqual([]);
    const policy = response.headers.get("Content-Security-Policy") ?? "";
    const nonce = nonceOf(policy);
    const scriptSrc = policy.split("; ").find((d) => d.startsWith("script-src ")) ?? "";
    expect(scriptSrc).not.toMatch(/blob:|'unsafe-inline'|'unsafe-eval'/);
    expect(nonce).toBeDefined();
    const nonces = scripts(body).flatMap((s) => (s.executable ? [s.nonce] : []));
    expect([...new Set(nonces)]).toEqual([nonce]);
  });

  it("a book's script file is served as text/plain, which nosniff refuses to run", async () => {
    await env.MEDIA.put("reader/sample-book/js/book.js", "window.ran = true;", {
      httpMetadata: { contentType: "text/javascript" },
    });
    const { response } = await fetchPath("/reader-assets/sample-book/js/book.js");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    expect(failed(response.headers)).toEqual([]);
    // Nor is an .ncx opened as a document; a page of the book still is.
    await env.MEDIA.put("reader/sample-book/toc.ncx", "<ncx/>");
    await env.MEDIA.put("reader/sample-book/ch1.xhtml", "<p>one</p>");
    const type = async (file: string) =>
      (await fetchPath(`/reader-assets/sample-book/${file}`)).response.headers.get("Content-Type");
    expect(await type("toc.ncx")).toBe("text/plain; charset=utf-8");
    expect(await type("ch1.xhtml")).toContain("application/xhtml+xml");
  });

  it("a book's manifest is asked for again after five minutes, and a rewrite shows at once; its other files keep for a year", async () => {
    await env.MEDIA.put("reader/sample-book/manifest.json", '{"toc":[]}');
    await env.MEDIA.put("reader/sample-book/ch1.xhtml", "<p>one</p>");
    const first = await fetchPath("/reader-assets/sample-book/manifest.json");
    expect(first.response.headers.get("Cache-Control")).toBe("public, max-age=300");
    await env.MEDIA.put("reader/sample-book/manifest.json", '{"toc":[1]}');
    expect((await fetchPath("/reader-assets/sample-book/manifest.json")).body).toBe('{"toc":[1]}');
    const page = await fetchPath("/reader-assets/sample-book/ch1.xhtml");
    expect(page.response.headers.get("Cache-Control")).toContain("immutable");
  });

  it("an upload's or a release's files are not found by anyone signed out, even where the file exists", async () => {
    for (const slug of ["u_someones", "r_a_release"]) {
      await env.MEDIA.put(`reader/${slug}/ch-one.xhtml`, "<p>Private.</p>");
      await env.MEDIA.put(`reader/${slug}/manifest.json`, "{}");
      for (const file of ["ch-one.xhtml", "manifest.json"]) {
        const { response } = await fetchPath(`/reader-assets/${slug}/${file}`);
        expect(response.status).toBe(404);
      }
    }
  });
});
