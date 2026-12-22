import { beforeEach, expect, test, vi } from "vitest";

let online = true;
const done: string[] = [];
const signOut = vi.fn(async () => {
  done.push("signed out");
});

vi.mock("@tanstack/react-query", () => ({ onlineManager: { isOnline: () => online } }));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: async () => null, removeMany: async () => void done.push("settings") },
}));
vi.mock("@/lib/api", () => ({
  api: { delete: async () => {} },
  authClient: { signOut },
  queryClient: { clear: () => void done.push("pages") },
}));
vi.mock("@/lib/book-file", () => ({ clearBookFiles: async () => void done.push("books") }));
vi.mock("@/lib/epub-content", () => ({ forgetBook: () => {} }));
vi.mock("@/lib/local-notifications", () => ({ cancelReminders: async () => {} }));
vi.mock("@/lib/push", () => ({ PUSH_TOKEN_KEY: "push_token" }));
vi.mock("@/lib/sync-queue", () => ({ clearQueue: async () => void done.push("queue") }));

const { signOutAndClear } = await import("../lib/sign-out");

beforeEach(() => {
  online = true;
  done.length = 0;
  signOut.mockClear();
});

test("with no connection it refuses, and nothing the reader wrote is dropped", async () => {
  online = false;
  await expect(signOutAndClear()).rejects.toThrow(/Connect to the internet/);
  expect(signOut).not.toHaveBeenCalled();
  expect(done).toEqual([]);
});

test("signs out, then clears the queue, the books, the settings and the loaded pages", async () => {
  await signOutAndClear();
  expect(done).toEqual(["signed out", "queue", "books", "settings", "pages"]);
});

test("the phone is cleared even when the server could not be told", async () => {
  signOut.mockRejectedValueOnce(new Error("timed out"));
  await signOutAndClear();
  expect(done).toEqual(["queue", "books", "settings", "pages"]);
});
