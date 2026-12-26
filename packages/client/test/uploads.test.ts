import { UPLOAD_MAX_BYTES } from "@foxing/types";
import { afterEach, expect, test, vi } from "vitest";
import { createApiClient } from "../src/http";
import { ownCopyProblem } from "../src/library";
import { sendUpload, sendUploads, UPLOAD_WAIT_MS, uploadProblem } from "../src/uploads";

afterEach(() => void vi.useRealTimers());

test("a file is refused before it is sent when it is no book, empty, or too big", () => {
  expect(uploadProblem({ name: "Emma.EPUB", size: UPLOAD_MAX_BYTES })).toBeNull();
  expect(uploadProblem({ name: "emma.azw3", size: 1 })).toBeNull();
  expect(uploadProblem({ name: "emma.pdf", size: 1 })).toMatch(/EPUB or Kindle/);
  expect(uploadProblem({ name: "emma.epub", size: 0 })).toMatch(/empty/);
  expect(uploadProblem({ name: "emma.epub", size: UPLOAD_MAX_BYTES + 1 })).toMatch(/over 40 MB/);
});

test("a file goes raw, with a type even when the phone knows none", async () => {
  const file = new Blob(["book"]);
  const fetch = vi.fn(async (_url: unknown, _init?: RequestInit) =>
    Response.json({ bookId: "b1" }, { status: 202 }),
  );
  expect(await sendUpload(createApiClient({ fetch }), file, UPLOAD_WAIT_MS)).toEqual({
    bookId: "b1",
  });
  const init = fetch.mock.calls[0][1];
  expect(init?.body).toBe(file);
  expect(init?.headers).toMatchObject({ "Content-Type": "application/octet-stream" });
});

test("a transfer that hangs, even when stopped, ends as a failure", async () => {
  vi.useFakeTimers();
  let signal: AbortSignal | null | undefined;
  const api = createApiClient({
    fetch: (_url, init) => {
      signal = init?.signal;
      return new Promise(() => {});
    },
  });
  const sent = expect(sendUpload(api, new Blob(["book"]), UPLOAD_WAIT_MS)).rejects.toMatchObject({
    code: "timeout",
  });
  await vi.advanceTimersByTimeAsync(UPLOAD_WAIT_MS);
  await sent;
  expect(signal?.aborted).toBe(true);
});

test("several files go one after another, and each that does not go is named", async () => {
  const fetch = vi.fn(async (_url: unknown, init?: RequestInit) =>
    init && (init.body as File).name === "full.epub"
      ? Response.json({ error: { message: "Your own books can take 2 GB." } }, { status: 409 })
      : Response.json({ bookId: "b1" }, { status: 202 }),
  );
  const named = (name: string) => new File(["book"], name);
  const left: number[] = [];
  const problems = await sendUploads(
    createApiClient({ fetch }),
    [named("emma.epub"), named("scan.pdf"), named("full.epub")],
    (n) => left.push(n),
  );
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(left).toEqual([3, 2, 1]);
  expect(problems).toHaveLength(2);
  expect(problems[0]).toMatch(/^scan\.pdf: Choose an EPUB/);
  expect(problems[1]).toMatch(/^full\.epub: /);
});

test("an own copy that was not shelved says why", () => {
  const none = { done: 1, matched: 0, found: 0, kept: 0, already: 0, skipped: 0, full: 0, club: 0 };
  expect(ownCopyProblem({ ...none, kept: 1 })).toBeNull();
  expect(ownCopyProblem({ ...none, already: 1 })).toMatch(/already on your shelf/);
  expect(ownCopyProblem({ ...none, skipped: 1 })).toMatch(/not allowed/);
  expect(ownCopyProblem({ ...none, full: 1 })).toMatch(/full/);
});
