// Which writes purge the stored public pages (workers/hono-step.ts): only one that changes what a stored page shows.
import { expect, it } from "vitest";
import { changesPages } from "../workers/hono-step";

const purges = (path: string, method: string, body?: unknown) =>
  changesPages(
    new Request(`https://foxing.test${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    path,
  );

it("purges for a reader's name, address, visibility and account, and for the admin API", async () => {
  expect(await purges("/api/v1/me", "PATCH", { displayName: "New Name" })).toBe(true);
  expect(await purges("/api/v1/me/username", "PUT", { username: "new" })).toBe(true);
  expect(await purges("/api/v1/me/visibility", "PUT", { profile: "private" })).toBe(true);
  expect(await purges("/api/v1/account", "DELETE")).toBe(true);
  expect(await purges("/api/v1/admin/books/b1", "PATCH", {})).toBe(true);
});

it("purges nothing for a profile save no stored page shows", async () => {
  expect(await purges("/api/v1/me", "PATCH", { bio: "Hello", timezone: "Europe/Paris" })).toBe(
    false,
  );
  expect(await purges("/api/v1/me", "PATCH")).toBe(false);
  expect(await purges("/api/v1/library/b1", "PUT", { status: "reading" })).toBe(false);
});
