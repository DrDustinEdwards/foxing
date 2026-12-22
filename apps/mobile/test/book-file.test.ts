import { beforeEach, expect, test, vi } from "vitest";

const files = new Map<string, string>();
type Answer = { status: number; headers: Record<string, string> };
// "hang" is a download that has not ended; `finish` ends it later.
let answer: Answer | Error | "hang";
let finish: (late: Answer) => void = () => {};
let online = true;
let signInReadable = true;
let sent: Record<string, string> = {};

vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: "doc/",
  getInfoAsync: async (path: string) => ({ exists: files.has(path) }),
  makeDirectoryAsync: async () => {},
  readDirectoryAsync: async (dir: string) =>
    Array.from(files.keys())
      .filter((name) => name.startsWith(dir))
      .map((name) => name.slice(dir.length)),
  readAsStringAsync: async (path: string) => {
    const text = files.get(path);
    if (text === undefined) throw new Error("no file");
    return text;
  },
  writeAsStringAsync: async (path: string, text: string) => void files.set(path, text),
  deleteAsync: async (path: string) => {
    for (const name of Array.from(files.keys()))
      if (name === path || (path.endsWith("/") && name.startsWith(path))) files.delete(name);
  },
  moveAsync: async ({ from, to }: { from: string; to: string }) => {
    files.set(to, files.get(from) ?? "");
    files.delete(from);
  },
  downloadAsync: async (_url: string, to: string, options: { headers: Record<string, string> }) => {
    sent = options.headers;
    if (answer instanceof Error) throw answer;
    const end = (got: Answer) => {
      files.set(to, got.status === 200 ? "new book" : "");
      return got;
    };
    if (answer === "hang")
      return new Promise<Answer>((done) => (finish = (late) => done(end(late))));
    return end(answer);
  },
}));
vi.mock("@/lib/api", () => ({
  API_URL: "https://example.test",
  sessionHeaders: async () => {
    if (!signInReadable) throw new Error("sign-in not readable");
    return { Cookie: "session" };
  },
}));
vi.mock("@foxing/client", () => ({ bookFilePath: (id: string) => `/books/${id}/file` }));
vi.mock("@tanstack/react-query", () => ({ onlineManager: { isOnline: () => online } }));

const { bookFileKey, clearBookFiles, ensureBookFile } = await import("../lib/book-file");

const key = bookFileKey("reader-1", "book-1");
const file = "doc/books/reader-1/book-1.epub";

beforeEach(() => {
  files.clear();
  online = true;
  vi.useRealTimers();
});

test("a first open downloads with the sign-in and keeps the version", async () => {
  answer = { status: 200, headers: { etag: '"v1"' } };
  expect(await ensureBookFile(key)).toBe(file);
  expect(sent).toEqual({ Cookie: "session" });
  expect(files.get(file)).toBe("new book");
  expect(files.get(`${file}.etag`)).toBe('"v1"');
});

test("an unchanged book keeps the copy already here", async () => {
  files.set(file, "old book").set(`${file}.etag`, '"v1"');
  answer = { status: 304, headers: {} };
  expect(await ensureBookFile(key)).toBe(file);
  expect(sent["If-None-Match"]).toBe('"v1"');
  expect(files.get(file)).toBe("old book");
  expect(Array.from(files.keys()).some((name) => name.endsWith(".part"))).toBe(false);
});

test("a server error does not take away a copy already here", async () => {
  files.set(file, "old book");
  answer = { status: 503, headers: {} };
  expect(await ensureBookFile(key)).toBe(file);
  files.clear();
  await expect(ensureBookFile(key)).rejects.toThrow("503");
});

test("a download that hangs opens the copy, and a late finish waits for the next open", async () => {
  vi.useFakeTimers();
  files.set(file, "old book").set(`${file}.etag`, '"v1"');
  answer = "hang";
  const open = ensureBookFile(key);
  await vi.advanceTimersByTimeAsync(8000);
  expect(await open).toBe(file);
  finish({ status: 200, headers: { ETag: 'W/"v2"' } });
  await vi.advanceTimersByTimeAsync(0);
  expect(files.get(file)).toBe("old book");
  answer = { status: 304, headers: {} };
  expect(await ensureBookFile(key)).toBe(file);
  expect(files.get(file)).toBe("new book");
  expect(sent["If-None-Match"]).toBe('"v2"');
  expect(Array.from(files.keys()).toSorted()).toEqual([file, `${file}.etag`]);
});

test("a late download outlives a second open, and keeps nothing after sign-out", async () => {
  vi.useFakeTimers();
  files.set(file, "old book");
  answer = "hang";
  const first = ensureBookFile(key);
  await vi.advanceTimersByTimeAsync(8000);
  await first;
  const finishFirst = finish;
  answer = { status: 304, headers: {} };
  await ensureBookFile(key);
  finishFirst({ status: 200, headers: {} });
  await vi.advanceTimersByTimeAsync(0);
  expect(files.get(`${file}.next`)).toBe("new book");

  answer = "hang";
  const again = ensureBookFile(key);
  await vi.advanceTimersByTimeAsync(8000);
  await again;
  await clearBookFiles();
  finish({ status: 200, headers: {} });
  await vi.advanceTimersByTimeAsync(0);
  expect(files.size).toBe(0);

  answer = "hang";
  const open = ensureBookFile(key).catch((e: Error) => e.message);
  await vi.advanceTimersByTimeAsync(10);
  await clearBookFiles();
  finish({ status: 200, headers: {} });
  expect(await open).toBe("Signed out.");
  expect(files.size).toBe(0);
});

test("a first download that hangs fails instead of waiting for ever", async () => {
  vi.useFakeTimers();
  answer = "hang";
  const open = ensureBookFile(key).catch((e: Error) => e.message);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(await open).toContain("too long");
});

test("offline, or with the connection failing, the copy already here opens", async () => {
  files.set(file, "old book");
  online = false;
  answer = new Error("must not be asked");
  expect(await ensureBookFile(key)).toBe(file);
  online = true;
  answer = new Error("connection lost");
  expect(await ensureBookFile(key)).toBe(file);
  signInReadable = false;
  expect(await ensureBookFile(key)).toBe(file);
  signInReadable = true;
  files.clear();
  await expect(ensureBookFile(key)).rejects.toThrow("connection lost");
});

test("a book the reader may no longer open is deleted", async () => {
  files.set(file, "old book").set(`${file}.etag`, '"v1"');
  answer = { status: 404, headers: {} };
  await expect(ensureBookFile(key)).rejects.toThrow("404");
  expect(files.size).toBe(0);
});

test("a late download of a book since taken away is not kept", async () => {
  vi.useFakeTimers();
  files.set(file, "old book");
  answer = "hang";
  const open = ensureBookFile(key);
  await vi.advanceTimersByTimeAsync(8000);
  await open;
  const finishLate = finish;
  answer = { status: 404, headers: {} };
  await expect(ensureBookFile(key)).rejects.toThrow("404");
  finishLate({ status: 200, headers: {} });
  await vi.advanceTimersByTimeAsync(0);
  expect(files.size).toBe(0);
});

test("an expired sign-in keeps the copy but does not open it", async () => {
  files.set(file, "old book");
  answer = { status: 401, headers: {} };
  await expect(ensureBookFile(key)).rejects.toThrow("401");
  expect(files.get(file)).toBe("old book");
});

test("sign-out deletes every reader's files", async () => {
  files.set(file, "old book").set("doc/epubs/abc.epub", "older");
  await clearBookFiles();
  expect(files.size).toBe(0);
});
