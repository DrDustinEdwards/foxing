// The book's share card when it cannot be drawn: the redirect goes to a cover Foxing serves, never to an address a reader wrote.
import { createExecutionContext, env } from "cloudflare:test";
import { RouterContextProvider } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { cloudflareContext } from "../app/context";
import { loader } from "../app/routes/og-book";
import { seedBook, wipe } from "./test-api";

vi.mock("../app/lib/og.server", () => ({
  ogCard: async () => new Response(null, { status: 503 }),
}));

beforeEach(wipe);

async function sentTo(slug: string) {
  const context = new RouterContextProvider();
  context.set(cloudflareContext, { env, ctx: createExecutionContext() } as never);
  const request = new Request(`https://foxing.test/og/book/${slug}`);
  const res = (await loader({ context, request, params: { slug } } as never)) as Response;
  expect(res.status).toBe(302);
  return res.headers.get("location");
}

it("redirects to the book's own cover, and to the site for a cover a reader wrote", async () => {
  await seedBook("ours", { coverUrl: "https://covers.foxing.app/ours.jpg" });
  await seedBook("theirs", { sourceType: "community", coverUrl: "https://evil.example/x.png" });
  await seedBook("none");
  expect(await sentTo("book-ours")).toBe("https://covers.foxing.app/ours.jpg");
  expect(await sentTo("book-theirs")).toBe("https://foxing.app/");
  expect(await sentTo("book-none")).toBe("https://foxing.app/");
});
