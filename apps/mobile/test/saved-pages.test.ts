import { QueryClient } from "@tanstack/react-query";
import { beforeEach, expect, test, vi } from "vitest";
import { renderHook } from "../../../packages/client/test/render-hook";

const files = new Map<string, string>();
const queryClient = new QueryClient();

vi.mock("expo-file-system/legacy", () => ({
  getInfoAsync: async (path: string) => ({ exists: files.has(path) }),
  makeDirectoryAsync: async () => {},
  readAsStringAsync: async (path: string) => files.get(path) ?? "",
  writeAsStringAsync: async (path: string, text: string) => void files.set(path, text),
  deleteAsync: async (path: string) => void files.delete(path),
  moveAsync: async ({ from, to }: { from: string; to: string }) => {
    files.set(to, files.get(from) ?? "");
    files.delete(from);
  },
}));
let leaveApp: (state: string) => void = () => {};
vi.mock("react-native", () => ({
  AppState: {
    addEventListener: (_: string, heard: (state: string) => void) => {
      leaveApp = heard;
      return { remove: () => {} };
    },
  },
}));
vi.mock("@foxing/client", () => ({
  keys: {
    me: ["me"],
    library: ["library"],
    readerPages: ["books", "reader"],
    allAnnotations: ["annotations"],
    orders: ["orders"],
  },
}));
vi.mock("@sentry/react-native", () => ({ captureException: () => {} }));
vi.mock("@/lib/api", () => ({ queryClient }));
vi.mock("@/lib/book-file", () => ({
  readerFolder: (userId: string) => `books/${userId}/`,
  makeReaderFolder: async () => {},
  moveLastFiles: async () => {},
}));

const { useSavedPages } = await import("../lib/saved-pages");
let open: { unmount: () => void } | undefined;
const signIn = (userId: string | null) => {
  open?.unmount();
  open = renderHook(() => useSavedPages(userId));
};
const file = "books/reader-1/pages.json";

beforeEach(() => {
  vi.useFakeTimers();
  files.clear();
  queryClient.clear();
});

test("what a reader loaded is saved, and comes back at the next launch", async () => {
  signIn("reader-1");
  await vi.advanceTimersByTimeAsync(0);
  await queryClient.fetchQuery({
    queryKey: ["books", "reader", "b1"],
    queryFn: () => ({ title: "Emma" }),
  });
  await vi.advanceTimersByTimeAsync(5000);
  expect(files.has(file)).toBe(true);

  queryClient.clear();
  signIn("reader-1");
  await vi.advanceTimersByTimeAsync(0);
  expect(queryClient.getQueryData(["books", "reader", "b1"])).toEqual({ title: "Emma" });
  // Due a refresh: the server's reading position replaces the saved one once there is a connection.
  expect(queryClient.getQueryState(["books", "reader", "b1"])?.isInvalidated).toBe(true);
});

test("leaving the app saves at once; a search is not kept; a page whose refresh failed is", async () => {
  signIn("reader-1");
  await vi.advanceTimersByTimeAsync(0);
  queryClient.setQueryData(["library"], ["b1"]);
  await queryClient
    .fetchQuery({
      queryKey: ["library"],
      queryFn: () => Promise.reject(new Error("no connection")),
      retry: false,
    })
    .catch(() => {});
  await queryClient.fetchQuery({ queryKey: ["search", "emma"], queryFn: () => ["b1"] });
  leaveApp("background");
  await vi.advanceTimersByTimeAsync(0);
  const saved = JSON.parse(files.get(file) ?? "{}") as {
    queries: { queryKey: string[]; state: { status: string } }[];
  };
  expect(saved.queries.map((q) => [q.queryKey[0], q.state.status])).toEqual([
    ["library", "success"],
  ]);
});

test("nothing is written after sign-out cleared the pages, or for nobody", async () => {
  signIn(null);
  signIn("reader-1");
  await vi.advanceTimersByTimeAsync(0);
  await queryClient.fetchQuery({ queryKey: ["me"], queryFn: () => ({ id: "reader-1" }) });
  queryClient.clear();
  await vi.advanceTimersByTimeAsync(5000);
  expect(files.size).toBe(0);
});

test("a saved file that cannot be read is deleted", async () => {
  files.set(file, "{not json");
  signIn("reader-1");
  await vi.advanceTimersByTimeAsync(0);
  expect(files.has(file)).toBe(false);
});

test("another reader signing in on the phone does not get the pages the last one left loaded", async () => {
  signIn("reader-1");
  await vi.advanceTimersByTimeAsync(0);
  queryClient.setQueryData(["library"], ["b1"]);

  signIn("reader-2");
  await vi.advanceTimersByTimeAsync(0);
  expect(queryClient.getQueryData(["library"])).toBeUndefined();
});
