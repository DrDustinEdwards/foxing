import { beforeEach, expect, test, vi } from "vitest";

let online = true;
const done: string[] = [];
const signOut = vi.fn(async () => {
  done.push("signed out");
});

vi.mock("@tanstack/react-query", () => ({ onlineManager: { isOnline: () => online } }));
const kept = new Map<string, string>();
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: async (key: string) => kept.get(key) ?? null,
    getAllKeys: async () => Array.from(kept.keys()),
    removeMany: async (keys: string[]) => {
      for (const key of keys) kept.delete(key);
      done.push("settings");
    },
  },
}));
const reported = vi.fn();
vi.mock("@sentry/react-native", () => ({ captureException: reported }));
let untoken: () => Promise<void> = async () => {};
vi.mock("@/lib/api", () => ({
  api: {
    delete: (path: string) => {
      done.push(path);
      return untoken();
    },
  },
  authClient: { signOut },
  QUEUE: "sync_queue",
  readerId: () => (done.includes("signed out") ? null : "u1"),
  queryClient: { clear: () => void done.push("pages") },
}));
let clearBooks = async () => void done.push("books");
vi.mock("@/lib/book-file", () => ({ clearBookFiles: () => clearBooks() }));
vi.mock("@/lib/epub-content", () => ({ forgetBook: () => {} }));
vi.mock("@/lib/haptics", () => ({ HAPTICS_KEY: "haptics_enabled" }));
vi.mock("@/lib/local-notifications", () => ({
  PUSH_ASKED_KEY: "push_permission_asked",
  cancelReminders: async () => void done.push("reminders"),
}));
vi.mock("@/lib/push", () => ({ PUSH_TOKEN_KEY: "push_token" }));
vi.mock("@/lib/saved-pages", () => ({ pagesSaved: async () => {} }));
vi.mock("@/lib/store", () => ({ closeStore: async () => void done.push("store") }));

const { signOutAndClear } = await import("../lib/sign-out");

beforeEach(() => {
  online = true;
  done.length = 0;
  signOut.mockClear();
  reported.mockClear();
  kept.clear();
  kept
    .set("reader.u1.sync_queue", "[]")
    .set("reader.u1.settings", "{}")
    .set("haptics_enabled", "false");
});

test("with no connection it refuses, and nothing the reader wrote is dropped", async () => {
  online = false;
  await expect(signOutAndClear()).rejects.toThrow(/Connect to the internet/);
  expect(signOut).not.toHaveBeenCalled();
  expect(done).toEqual([]);
});

const CLEARED = ["books", "pages", "reminders", "settings", "store"];

test("signs out, then clears all of the reader's and leaves what is the phone's", async () => {
  await signOutAndClear();
  expect(done[0]).toBe("signed out");
  // The loaded pages go first, so none is saved again into the folder being deleted.
  expect(done[1]).toBe("pages");
  expect(done.slice(1).toSorted()).toEqual(CLEARED);
  expect(Array.from(kept.keys())).toEqual(["haptics_enabled"]);
});

test("what another reader on this phone has not sent yet waits for them", async () => {
  kept.set("reader.u2.sync_queue", "[1]").set("reader.u2.settings", "{}");
  await signOutAndClear();
  expect(Array.from(kept.keys())).toEqual(["haptics_enabled", "reader.u2.sync_queue"]);
});

test("the phone is cleared even when the server could not be told, or one step fails", async () => {
  signOut.mockRejectedValueOnce(new Error("timed out"));
  clearBooks = async () => {
    throw new Error("disk");
  };
  await signOutAndClear();
  expect(done.toSorted()).toEqual(CLEARED.filter((step) => step !== "books"));
  expect(reported).toHaveBeenCalledTimes(1);
});

test("the push token comes off the account first, and is not waited for longer than three seconds", async () => {
  vi.useFakeTimers();
  kept.set("push_token", "Expo[1]");
  untoken = () => new Promise(() => {});
  const out = signOutAndClear();
  await vi.advanceTimersByTimeAsync(2999);
  expect(done).toEqual(["/push/Expo%5B1%5D"]);
  await vi.advanceTimersByTimeAsync(1);
  await out;
  expect(done[1]).toBe("signed out");
  vi.useRealTimers();
});
