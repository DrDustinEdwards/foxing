// The edge page cache's one rule Foxing owns (workers/app.ts): an anonymous GET of a public page
// leaves marked for the edge, and a signed-in request for the same page is stored nowhere, so a
// page rendered for one reader can never be handed to another. And who is counted: only that anonymous page has the beacon.
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { schema } from "@foxing/core";
import { describe, expect, it } from "vitest";
import worker from "../workers/app";
import { signInHarness, userByEmail } from "./sign-in-harness";
import { db } from "./test-api";

async function openHome(headers?: HeadersInit, path = "/") {
  const ctx = createExecutionContext();
  const response = await worker.fetch(
    new Request(`https://foxing.test${path}`, { headers }),
    env as unknown as Env,
    ctx,
  );
  const html = await response.text();
  await waitOnExecutionContext(ctx);
  return { headers: response.headers, html };
}

describe("edge page cache", () => {
  it("an anonymous public page is shared at the edge; a signed-in one is stored nowhere", async () => {
    const { headers: anonymous } = await openHome();
    // Every HTML page leaves with no-transform (untransformedPages), so the edge edits none and its ETag survives.
    expect(anonymous.get("Cache-Control")).toBe("public, max-age=0, no-transform");
    expect(anonymous.get("Cloudflare-CDN-Cache-Control")).toMatch(/^max-age=\d+/);
    expect(anonymous.get("Cache-Tag")).toBe("pages");

    const { headers: signedIn } = await openHome({
      Cookie: "__Secure-better-auth.session_token=x",
    });
    expect(signedIn.get("Cache-Control")).toBe("private, no-store, no-transform");
    expect(signedIn.get("Cloudflare-CDN-Cache-Control")).toBeNull();
    expect(signedIn.get("Cache-Tag")).toBeNull();
  });

  it("stores the club list for a signed-out reader only", async () => {
    const { headers: anonymous } = await openHome(undefined, "/clubs");
    expect(anonymous.get("Cloudflare-CDN-Cache-Control")).toBe(
      "max-age=60, stale-while-revalidate=0",
    );

    const { headers: signedIn } = await openHome(
      { Cookie: "__Secure-better-auth.session_token=x" },
      "/clubs",
    );
    expect(signedIn.get("Cache-Control")).toBe("private, no-store, no-transform");
    expect(signedIn.get("Cloudflare-CDN-Cache-Control")).toBeNull();
  });

  it("stores a club's page for a signed-out reader whose address carries no code", async () => {
    await signInHarness((env as unknown as Env).BETTER_AUTH_SECRET).then((h) =>
      h.signIn("leader@example.com"),
    );
    const { id } = await userByEmail("leader@example.com");
    await db()
      .insert(schema.clubs)
      .values({ id: "open", slug: "open", name: "Open", creatorId: id, publishedAt: new Date() });

    const { headers: anonymous } = await openHome(undefined, "/clubs/open");
    expect(anonymous.get("Cloudflare-CDN-Cache-Control")).toBe(
      "max-age=60, stale-while-revalidate=0",
    );
    for (const [cookie, path] of [
      [undefined, "/clubs/open?code=abc"],
      ["__Secure-better-auth.session_token=x", "/clubs/open"],
    ] as const) {
      const { headers } = await openHome(cookie ? { Cookie: cookie } : undefined, path);
      expect(headers.get("Cache-Control")).toBe("private, no-store, no-transform");
      expect(headers.get("Cloudflare-CDN-Cache-Control") ?? "no-store").toBe("no-store");
    }
  });

  it("counts a visitor who is signed out, and never a reader, onboarded or not", async () => {
    expect((await openHome()).html).toContain("data-cf-beacon");

    const { signIn } = await signInHarness((env as unknown as Env).BETTER_AUTH_SECRET);
    const Cookie = await signIn("counted@example.com");
    const onboarding = (await openHome({ Cookie })).html;
    expect(onboarding).toContain("</html>");
    expect(onboarding).not.toContain("data-cf-beacon");

    const { id } = await userByEmail("counted@example.com");
    await db()
      .insert(schema.profiles)
      .values({ id, username: "counted", createdAt: new Date(), updatedAt: new Date() });
    const reader = (await openHome({ Cookie })).html;
    // A signed-in page hydrates, which is what says the session was read.
    expect(reader).toContain("/stub-entry.js");
    expect(reader).not.toContain("data-cf-beacon");
  });
});
