// The read A leads and B sits in, which the social specs share. The accounts come from scripts/seed-e2e-social.mjs; the read is setup,
// made through A's and B's own calls to the site.
import { type Browser, expect } from "@playwright/test";

export const SLUG = process.env.E2E_BOOK_SLUG ?? "said-the-fisherman-pickthall";

type Api = {
  get: (path: string) => Promise<unknown>;
  send: (method: string, path: string, data?: unknown) => Promise<unknown>;
};

// One reader's own calls to the site, each checked.
async function apiOf(
  browser: Browser,
  storageState: string,
): Promise<Api & { close: () => Promise<void> }> {
  const ctx = await browser.newContext({ storageState });
  const send = async (method: string, path: string, data?: unknown) => {
    const res = await ctx.request.fetch(`/api/v1${path}`, { method, data });
    expect(res.ok(), `${method} ${path} answered ${res.status()}: ${await res.text()}`).toBe(true);
    return res.status() === 204 ? null : res.json();
  };
  return { get: (path) => send("GET", path), send, close: () => ctx.close() };
}

type MyReads = {
  reads: {
    id: string;
    title: string;
    state: string;
    book: { slug: string } | null;
    seat: { role: string; status: string };
  }[];
};
const holds = (list: MyReads, readId?: string) =>
  list.reads.find(
    (r) =>
      (readId ? r.id === readId : r.book?.slug === SLUG && r.seat.role === "owner") &&
      r.seat.status === "active" &&
      (r.state === "draft" || r.state === "open" || r.state === "running"),
  );

/**
 * A leads a self-paced read of the book, whose chapters are all open and which never ends by itself, and B holds a seat in it. Made
 * once and found again on later runs, whatever it is called: A's own calls make, schedule and publish it, and B's own calls join it
 * and mark its first chapter finished, which opens that chapter's talk to B. Answers its title and that chapter's title.
 */
export async function ensureRead(browser: Browser): Promise<{ title: string; chapter: string }> {
  const a = await apiOf(browser, "e2e/.auth/plus.json");
  const b = await apiOf(browser, "e2e/.auth/social-b.json");
  const book = (await a.get(`/books/${SLUG}/chapters`)) as {
    bookId: string;
    chapters: { id: string; isBody: boolean }[];
  };
  let read = holds((await a.get("/reads/mine")) as MyReads);
  if (!read) {
    const title = "E2E social read";
    const made = (await a.send("POST", "/reads", {
      title,
      about: "The shared-notes test reads here.",
      bookId: book.bookId,
      timezone: "America/Chicago",
      visibility: "private",
      selfPaced: true,
    })) as { read: { id: string } };
    read = {
      id: made.read.id,
      title,
      state: "draft",
      book: { slug: SLUG },
      seat: { role: "owner", status: "active" },
    };
  }
  type ReadPage = {
    chapters: { chapterId: string; title: string; isOpen: boolean }[];
    leading: { joinCode: string | null } | null;
  };
  const page = (await a.get(`/reads/${read.id}`)) as ReadPage;
  if (page.chapters.length === 0) {
    const chapterIds = book.chapters.filter((c) => c.isBody).map((c) => c.id);
    await a.send("PUT", `/reads/${read.id}/schedule`, { chapterIds });
  }
  if (read.state === "draft") await a.send("POST", `/reads/${read.id}/publish`);
  // The read is private, so B joins by its invite code, as a reader with the link would.
  if (!holds((await b.get("/reads/mine")) as MyReads, read.id))
    await b.send("POST", `/join/${page.leading?.joinCode}`);
  // The highlights A shared and never removed, from runs that failed before their last step: enough of them cover every paragraph
  // of the chapter, and the test then finds no unmarked passage.
  const mine = (await a.get("/annotations?types=highlight")) as {
    notes: { id: string; visibility: string; book: { slug: string } | null }[];
  };
  for (const n of mine.notes) {
    if (n.book?.slug === SLUG && n.visibility === "read")
      await a.send("DELETE", `/annotations/${n.id}`);
  }
  const first = ((await a.get(`/reads/${read.id}`)) as ReadPage).chapters.find((c) => c.isOpen);
  expect(first, "the read has no open chapter").toBeDefined();
  await b.send("PUT", `/books/${book.bookId}/chapters/${first!.chapterId}/finished`, {});
  await a.close();
  await b.close();
  return { title: read.title, chapter: first!.title };
}
