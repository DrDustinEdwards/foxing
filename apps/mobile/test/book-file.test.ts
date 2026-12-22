import { beforeEach, expect, test, vi } from "vitest";

const files = new Map<string, string>();
let answer: { status: number; headers: Record<string, string> } | Error;
let online = true;
let sent: Record<string, string> = {};

vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: "doc/",
  getInfoAsync: async (path: string) => ({ exists: files.has(path) }),
  makeDirectoryAsync: async () => {},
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
    files.set(to, answer.status === 200 ? "new book" : "");
    return answer;
  },
}));
vi.mock("@/lib/api", () => ({
  API_URL: "https://example.test",
  sessionHeaders: async () => ({ Cookie: "session" }),
}));
vi.mock("@foxing/client", () => ({ bookFilePath: (id: string) => `/books/${id}/file` }));
vi.mock("@tanstack/react-query", () => ({ onlineManager: { isOnline: () => online } }));

const { bookFileKey, clearBookFiles, ensureBookFile } = await import("../lib/book-file");

const key = bookFileKey("reader-1", "book-1");
const file = "doc/books/reader-1/book-1.epub";

beforeEach(() => {
  files.clear();
  online = true;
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
  expect(files.has(`${file}.part`)).toBe(false);
});

test("offline, or with the connection failing, the copy already here opens", async () => {
  files.set(file, "old book");
  online = false;
  answer = new Error("must not be asked");
  expect(await ensureBookFile(key)).toBe(file);
  online = true;
  answer = new Error("connection lost");
  expect(await ensureBookFile(key)).toBe(file);
  files.clear();
  await expect(ensureBookFile(key)).rejects.toThrow("connection lost");
});

test("a book the reader may no longer open is deleted", async () => {
  files.set(file, "old book").set(`${file}.etag`, '"v1"');
  answer = { status: 404, headers: {} };
  await expect(ensureBookFile(key)).rejects.toThrow("404");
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
