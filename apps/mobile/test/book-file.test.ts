import { beforeEach, expect, test, vi } from "vitest";

const files = new Map<string, string>();
type Answer = { status: number; headers: Record<string, string> };
const BOOK = { "Content-Type": "application/epub+zip" };
// "hang" is a download that has not ended; `finish` ends it later.
let answer: Answer | Error | "hang";
let finish: (late: Answer) => void = () => {};
let online = true;
let signInReadable = true;
let sent: Record<string, string> = {};

vi.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "doc/",
  documentDirectory: "old/",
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

/** Opens the book and lets the check behind it end. */
async function open() {
  const at = await ensureBookFile(key);
  await new Promise((done) => setTimeout(done));
  return at;
}

test("a first open downloads with the sign-in and keeps the version", async () => {
  answer = { status: 200, headers: { ...BOOK, etag: '"v1"' } };
  expect(await open()).toBe(file);
  expect(sent).toEqual({ Cookie: "session" });
  expect(files.get(file)).toBe("new book");
  expect(files.get(`${file}.etag`)).toBe('"v1"');
});

test("an unchanged book keeps the copy already here", async () => {
  files.set(file, "old book").set(`${file}.etag`, '"v1"');
  answer = { status: 304, headers: {} };
  expect(await open()).toBe(file);
  expect(sent["If-None-Match"]).toBe('"v1"');
  expect(Array.from(files.keys())).toEqual([file, `${file}.etag`]);
});

test("the copy here opens without waiting, and a changed book is there at the next open", async () => {
  files.set(file, "old book").set(`${file}.etag`, '"v1"');
  answer = "hang";
  expect(await open()).toBe(file);
  finish({ status: 200, headers: { ...BOOK, ETag: 'W/"v2"' } });
  await new Promise((done) => setTimeout(done));
  expect(files.get(file)).toBe("old book");
  answer = { status: 304, headers: {} };
  expect(await open()).toBe(file);
  expect(files.get(file)).toBe("new book");
  expect(sent["If-None-Match"]).toBe('"v2"');
  expect(Array.from(files.keys()).toSorted()).toEqual([file, `${file}.etag`]);
});

test("a server error, a lost connection, or a sign-in page takes nothing away and is never the book", async () => {
  const wrong: (Answer | Error)[] = [
    { status: 503, headers: {} },
    { status: 401, headers: {} },
    { status: 200, headers: { "content-type": "text/html" } },
    new Error("connection lost"),
  ];
  for (answer of wrong) {
    files.set(file, "old book");
    expect(await open()).toBe(file);
    expect(Array.from(files)).toEqual([[file, "old book"]]);
    files.clear();
    await expect(open()).rejects.toThrow();
    expect(files.size).toBe(0);
  }
});

test("offline, or with the sign-in not readable, the copy already here opens", async () => {
  files.set(file, "old book");
  online = false;
  sent = {};
  answer = { status: 304, headers: {} };
  expect(await open()).toBe(file);
  expect(sent).toEqual({});
  online = true;
  signInReadable = false;
  expect(await open()).toBe(file);
  signInReadable = true;
});

test("a first download that hangs fails instead of waiting for ever", async () => {
  vi.useFakeTimers();
  answer = "hang";
  const opening = ensureBookFile(key).catch((e: Error) => e.message);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(await opening).toContain("too long");
});

test.each([403, 404])(
  "a book the reader may no longer open (%i) stays while it is open and is deleted at the next open",
  async (status) => {
    files.set(file, "old book").set(`${file}.etag`, '"v1"');
    answer = { status, headers: {} };
    await open();
    expect(files.get(file)).toBe("old book");
    await expect(open()).rejects.toThrow("not on your shelf");
    expect(files.size).toBe(0);
  },
);

test("sign-out deletes every reader's files, and a download still running keeps nothing", async () => {
  answer = "hang";
  const opening = ensureBookFile(key).catch((e: Error) => e.message);
  await new Promise((done) => setTimeout(done));
  files.set("doc/books/reader-2/book-1.epub", "theirs");
  files.set("old/books/reader-2/book-1.epub", "an earlier build's copy");
  await clearBookFiles();
  finish({ status: 200, headers: BOOK });
  expect(await opening).toContain("signed out");
  expect(files.size).toBe(0);
});
