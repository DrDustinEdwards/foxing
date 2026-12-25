// Writers' pages (writers.ts in @foxing/types). Its own entry, not part of the barrel, so only the pages that show a writer load it. Joining,
// paying, leaving and the shared emails are the read hooks with the page's id.
import type * as W from "@foxing/types";
import { useQuery } from "@tanstack/react-query";
import { useSeededQuery } from "capsomer/react/data";
import { path } from "./http";
import { keys } from "./keys";
import { WRITERS_OPEN } from "./not-open";
import { useRefundOrder } from "./orders";
import { useApi } from "./provider";
import { useWrite } from "./query";
import { money } from "./read-words";

export function useWriterPage<S extends W.WriterPage | undefined = undefined>(
  username: string,
  seed?: S,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.writer(username),
      queryFn: () => api.get<W.WriterPage>(path`/writers/${username}`),
    },
    seed,
  );
}

export function useWritersIndex<S extends W.WritersIndex | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.writersIndex,
      queryFn: () => api.get<W.WritersIndex>("/writers"),
      enabled: WRITERS_OPEN,
    },
    seed,
  );
}

/** For the phone, whose notifications and Today name a writer's page as a read. Asked only once no read answered to `pageId`. */
export function useWriterAt(pageId: string, chapterId: string, enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.writers, "at", pageId, chapterId],
    queryFn: () =>
      api.get<W.WriterAt>(
        path`/writers/at/${pageId}` + (chapterId ? path`?chapter=${chapterId}` : ""),
      ),
    enabled,
  });
}

/** The writer of the release being read. The website's loader has it with the book. */
export function useAfterChapter(bookId: string) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.writers, "after", bookId],
    queryFn: () =>
      api.get<{ after: W.AfterChapter | null }>(path`/books/${bookId}/writer`).then((r) => r.after),
  });
}

export function useMyWriterPage<S extends W.MyWriterPage | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    { queryKey: keys.myWriterPage, queryFn: () => api.get<W.MyWriterPage>("/writers/me") },
    seed,
  );
}

export function useSaveWriterPage() {
  const api = useApi();
  return useWrite<W.WriterPageInput, W.MyWriterPage>({
    write: (input) => api.put("/writers/me", { ...input }),
    invalidates: () => [keys.writers],
  });
}

export function useSetRecommendations() {
  const api = useApi();
  return useWrite<string[], W.MyWriterPage>({
    write: (usernames) => api.put("/writers/me/recommendations", { usernames }),
    invalidates: () => [keys.writers],
  });
}

/** `input` null takes the book off the writer's page. */
export function useSetReleasePage() {
  const api = useApi();
  return useWrite<{ id: string; input: W.ReleasePageInput | null }, { release: W.ReleasePage }>({
    write: ({ id, input }) =>
      input
        ? api.put(path`/releases/${id}/page`, { ...input })
        : api.delete(path`/releases/${id}/page`),
    invalidates: () => [keys.releases, keys.writers],
  });
}

/** Gives a writer the follower's email, or takes it back. */
export function useShareEmail() {
  const api = useApi();
  return useWrite<{ writerId: string; shareEmail: boolean }, { ok: true }>({
    write: ({ writerId, shareEmail }) => api.patch(path`/follows/${writerId}`, { shareEmail }),
    invalidates: () => [keys.writers],
  });
}

/** Buys a writer's finished ebook: opens Stripe's checkout, whose page is the answer's `url`. */
export function useBookCheckout(bookId: string) {
  const api = useApi();
  return useWrite<void, W.CheckoutResult>({
    write: () => api.post(path`/releases/${bookId}/checkout`),
    invalidates: () => [keys.orders],
  });
}

export const WRITERS_WORDS = {
  rising:
    "By readers who finished a chapter, plus the writer's new followers, over the last 14 days.",
  newest: "By the day the first chapter opened.",
  none: "No writer has opened a book here yet.",
};

export const MEMBERSHIP_WORDS = {
  what: "Members read each chapter the day it opens.",
  terms: "Foxing keeps 10% after card fees.",
  ends: "This ends the membership when you save. Nobody is charged again, and members read on to the end of the month they paid for.",
};

export const RECOMMEND_NOTE = "Your readers see them on your page and at the end of each chapter.";

/** "3 members · 1 follower". */
export const pageCounts = ({ members, followers }: NonNullable<W.MyWriterPage["page"]>) =>
  `${members} ${members === 1 ? "member" : "members"} · ${followers} ${followers === 1 ? "follower" : "followers"}`;

export const isMember = ({ viewer: { seat } }: W.WriterPage) =>
  seat?.status === "active" || seat?.status === "past_due";

/** Which chapters are free, and when the rest are. `members` is whether the page sells a membership. */
export function freeWords(book: W.WriterBook, members: boolean): string {
  const { freeChapters: n, freeAfterDays: days } = book;
  if (days === 0) return "Every chapter is free as it opens.";
  const first = n === 1 ? "The first chapter is free." : `The first ${n} chapters are free.`;
  const who = members ? "members get them" : "they open";
  if (days === null) return members ? `${first} The rest are for members.` : first;
  return `${first} Later ones are free ${days} ${days === 1 ? "day" : "days"} after ${who}.`;
}

/**
 * The day beside a chapter that is this viewer's: the writer and a member read it as it opens, anyone else when it is free. `at` null
 * for a visitor is "members only". Nothing beside a chapter the viewer can already read, but for the writer, who sees every day.
 */
export function chapterDay(c: W.WriterChapter, page: W.WriterPage) {
  if (c.isOpen && !page.viewer.isOwner) return null;
  const own = page.viewer.isOwner || isMember(page);
  return { own, at: own ? c.opensAt : c.freeAt };
}

/** The ebooks this reader bought and still has. They stay when a writer takes the book or their page away. */
export const boughtBooks = (orders: W.Order[]) =>
  orders.flatMap((order) =>
    order.book && (order.status === "paid" || order.status === "disputed")
      ? [{ order, book: order.book }]
      : [],
  );

/** Giving a bought ebook back: the write, and the words both apps ask with first; `ask` is null once nothing of it can be refunded. */
export function useGiveBack({ order, book }: ReturnType<typeof boughtBooks>[number]) {
  const refund = useRefundOrder();
  const back = money(order.refundableCents, order.price.currency);
  return {
    pending: refund.pending,
    error: refund.error,
    run: () => refund.run(order.id),
    ask:
      order.refundableCents > 0
        ? {
            label: `Give it back for ${back}`,
            title: `Give ${book.title} back?`,
            body: `You get ${back} back, and the book leaves your library.`,
            action: "Give it back",
          }
        : null,
  };
}
