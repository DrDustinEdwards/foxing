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
    setItem: async (key: string, value: string) => void kept.set(key, value),
    getAllKeys: async () => Array.from(kept.keys()),
    removeMany: async (keys: string[]) => {
      for (const key of keys) kept.delete(key);
      done.push("settings");
    },
  },
}));
const reported = vi.fn();
vi.mock("@sentry/react-native", () => ({ captureException: reported }));
const asked: { title: string; buttons?: { text: string; onPress?: () => void }[] }[] = [];
vi.mock("expo", () => ({ uuid: { v4: () => crypto.randomUUID() } }));
vi.mock("react-native", () => ({
  Alert: {
    alert: (title: string, _body?: string, buttons?: { text: string; onPress?: () => void }[]) =>
      void asked.push({ title, buttons }),
  },
}));
vi.mock("@foxing/client/read-words", () => ({
  count: (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`,
}));
let untoken: () => Promise<void> = async () => {};
/** What the server does with the queue when it is sent. */
let sync: () => Promise<void> = async () => {};
vi.mock("@/lib/api", () => ({
  api: {
    delete: (path: string) => {
      done.push(path);
      return untoken();
    },
  },
  authClient: { signOut },
  syncNow: () => {
    done.push("sent");
    return sync();
  },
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

const { signOut: signOutButton, signOutAndClear, UnsentWrites } = await import("../lib/sign-out");

beforeEach(() => {
  online = true;
  done.length = 0;
  signOut.mockClear();
  reported.mockClear();
  asked.length = 0;
  sync = async () => void kept.set("reader.u1.sync_queue", "[]");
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
  expect(done.slice(0, 2)).toEqual(["sent", "signed out"]);
  // The loaded pages go first, so none is saved again into the folder being deleted.
  expect(done[2]).toBe("pages");
  expect(done.slice(2).toSorted()).toEqual(CLEARED);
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
  expect(done.toSorted()).toEqual(
    [...CLEARED.filter((step) => step !== "books"), "sent"].toSorted(),
  );
  expect(reported).toHaveBeenCalledTimes(1);
});

test("the push token comes off the account first, and is not waited for longer than three seconds", async () => {
  vi.useFakeTimers();
  kept.set("push_token", "Expo[1]");
  untoken = () => new Promise(() => {});
  const out = signOutAndClear();
  await vi.advanceTimersByTimeAsync(2999);
  expect(done).toEqual(["sent", "/push/Expo%5B1%5D"]);
  await vi.advanceTimersByTimeAsync(1);
  await out;
  expect(done[2]).toBe("signed out");
  vi.useRealTimers();
});

const UNSENT = JSON.stringify([{ id: "a1" }, { id: "a2" }]);

test("what the reader wrote is sent before the phone is cleared", async () => {
  kept.set("reader.u1.sync_queue", UNSENT);
  await signOutAndClear();
  expect(done.slice(0, 2)).toEqual(["sent", "signed out"]);
});

test("writes the server did not take are kept, and the reader stays signed in", async () => {
  kept.set("reader.u1.sync_queue", UNSENT);
  sync = async () => {};
  const refusal = await signOutAndClear().catch((error: unknown) => error);
  expect(refusal).toBeInstanceOf(UnsentWrites);
  expect((refusal as Error).message).toBe("2 changes could not be sent to Foxing yet.");
  expect(signOut).not.toHaveBeenCalled();
  expect(kept.get("reader.u1.sync_queue")).toBe(UNSENT);
});

test("a send that hangs is not waited for, and what it did not send is still counted", async () => {
  vi.useFakeTimers();
  kept.set("reader.u1.sync_queue", UNSENT);
  sync = () => new Promise(() => {});
  const refusal = signOutAndClear().catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await refusal).toBeInstanceOf(UnsentWrites);
  vi.useRealTimers();
});

test("the button asks before unsent writes go, and they go only on a yes", async () => {
  kept.set("reader.u1.sync_queue", UNSENT);
  sync = async () => {};
  await signOutButton();
  expect(asked[0].title).toBe("2 changes could not be sent to Foxing yet.");
  expect(asked[0].buttons?.map((button) => button.text)).toEqual([
    "Stay signed in",
    "Sign out and lose them",
  ]);
  expect(signOut).not.toHaveBeenCalled();
  asked[0].buttons?.[1].onPress?.();
  await vi.waitFor(() => expect(Array.from(kept.keys())).toEqual(["haptics_enabled"]));
  expect(signOut).toHaveBeenCalledTimes(1);
});

test("the button says why when there is no connection", async () => {
  online = false;
  await signOutButton();
  expect(asked[0].title).toBe("Couldn't sign out");
  expect(asked[0].buttons).toBeUndefined();
});
