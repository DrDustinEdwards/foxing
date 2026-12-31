// Book clubs (book-clubs.ts in @foxing/types), a book's forum, and what reads and clubs share on their own pages: invites, joining, the
// welcome, ratings, "For you", reading together, and a meeting's preparation. Its own entry, not part of the barrel, so the pages that
// show none of these do not load it. A club's seats, talk, polls and people are the read hooks with the club's id: useJoinRead, useLeaveRead, useReadPeople,
// useCreateThread and the rest.
import type * as W from "@foxing/types";
import type { QueryKey } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import { useSeededQuery } from "capsomer/react/data";
import { useEffect, useState } from "react";
import { type ApiClient, path, qs } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useWrite } from "./query";
import { useCreatePoll } from "./read-talk";
import { useReadPeople } from "./reads";
import { ratingsWords } from "./talk-words";

const reads = (): QueryKey[] => [keys.reads, keys.accountClubs];

/** The Book clubs page: the reader's own clubs, then public ones they are not in. */
export function useBookClubsIndex() {
  const api = useApi();
  return useQuery({
    queryKey: keys.bookClubsIndex,
    queryFn: async (): Promise<W.BookClubsIndex> => {
      const [own, listed] = await Promise.all([
        ownClubs(api),
        api.get<{ clubs: W.BookClubCard[] }>("/clubs"),
      ]);
      const mineIds = new Set(own.mine.map((c) => c.id));
      return { ...own, discover: listed.clubs.filter((c) => !mineIds.has(c.id)) };
    },
  });
}

type OwnClubs = Pick<W.BookClubsIndex, "mine" | "closed">;

const ownClubs = async (api: ApiClient): Promise<OwnClubs> => {
  const [mine, closed] = await Promise.all([
    api.get<{ clubs: W.MyBookClubCard[] }>("/clubs/mine"),
    api.get<{ clubs: W.ClosedClub[] }>("/clubs/closed"),
  ]);
  return { mine: mine.clubs, closed: closed.clubs };
};

/** Only the reader's own clubs, for the web's page, whose address does the finding. */
export function useMyBookClubs<S extends OwnClubs | undefined = undefined>(
  seed?: S,
  enabled = true,
) {
  const api = useApi();
  return useSeededQuery(
    { queryKey: [...keys.bookClubsIndex, "mine"], enabled, queryFn: () => ownClubs(api) },
    seed,
  );
}

/**
 * A book's open talk page: its general threads and each chapter's talk, open once the reader has got that far. Its threads and posts
 * are the read hooks with `forum.id` (useCreateThread, useReadThreads, useThreadPage, useCreatePost); a chapter's thread is
 * GET /books/:id/forum/chapters/:chapterId.
 */
export function useBookForum<S extends W.BookForumPage | undefined = undefined>(
  bookIdOrSlug: string,
  seed?: S,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.bookForum(bookIdOrSlug),
      queryFn: () => api.get<W.BookForumPage>(path`/books/${bookIdOrSlug}/forum`),
    },
    seed,
  );
}

/** A chapter's thread on the book's forum, made on first need. Refused with `chapter_closed` until the reader has got that far. */
export function useForumChapter(bookIdOrSlug: string, chapterId: string, enabled = true) {
  const api = useApi();
  return useSeededQuery({
    queryKey: [...keys.bookForum(bookIdOrSlug), chapterId],
    enabled,
    queryFn: () =>
      api.get<W.ReadThreadPage>(path`/books/${bookIdOrSlug}/forum/chapters/${chapterId}`),
  });
}

/** `code` opens a link-only club to a person who is not in it yet. */
export function useBookClubPage<S extends W.BookClubPage | undefined = undefined>(
  idOrSlug: string,
  seed?: S,
  code?: string,
  enabled = true,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.bookClubPage(idOrSlug, code),
      enabled,
      queryFn: () => api.get<W.BookClubPage>(path`/clubs/${idOrSlug}` + qs({ code })),
    },
    seed,
  );
}

export function useCreateBookClub() {
  const api = useApi();
  return useWrite<W.CreateBookClubInput, { club: W.BookClubCard }>({
    write: (input) => api.post("/clubs", { ...input }),
    invalidates: reads,
  });
}

export function useUpdateBookClub() {
  const api = useApi();
  return useWrite<{ clubId: string } & W.UpdateBookClubInput, { club: W.BookClubCard }>({
    write: ({ clubId, ...fields }) => api.patch(path`/clubs/${clubId}`, fields),
    invalidates: reads,
  });
}

/** The leader closes a club that is between books; what it read stays, each read on its own. */
export function useDeleteBookClub() {
  const api = useApi();
  return useWrite<{ clubId: string }, { ok: true }>({
    write: ({ clubId }) => api.delete(path`/clubs/${clubId}`),
    invalidates: reads,
  });
}

/** The leader brings back a club they closed in the last 30 days. */
export function useRestoreBookClub() {
  const api = useApi();
  return useWrite<{ clubId: string }, { club: W.BookClubCard }>({
    write: ({ clubId }) => api.post(path`/clubs/${clubId}/restore`),
    invalidates: reads,
  });
}

/** "Pick our next book": a read inside the club with a seat for every member. Published at once when it is self-paced. */
export function useStartClubRead() {
  const api = useApi();
  return useWrite<{ clubId: string } & W.StartClubReadInput, { read: W.ReadInfo }>({
    write: ({ clubId, ...input }) => api.post(path`/clubs/${clubId}/reads`, input),
    // A poll that started this read shows it, so the club's page is asked again too.
    invalidates: () => [...reads(), keys.readPages],
  });
}

/** The club's shelf, for a member: its want list, suggestions, record, goal and what is coming up. */
export function useClubShelf(clubId: string) {
  const api = useApi();
  return useSeededQuery({
    queryKey: keys.clubShelf(clubId),
    queryFn: () => api.get<W.ClubShelf>(path`/clubs/${clubId}/shelf`),
  });
}

/** A club's year, for its members; `null` is this year. */
export function useClubYear(idOrSlug: string, year: number | null) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.bookClubPage(idOrSlug), "year", year],
    queryFn: () => api.get<W.ClubYear>(path`/clubs/${idOrSlug}/year` + (year ? `/${year}` : "")),
  });
}

/** A read's own copy of its book: everyone's shared notes as far as this reader has read. */
export function useReadKeepsake(idOrSlug: string) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.reads, "keepsake", idOrSlug],
    queryFn: () => api.get<W.ReadKeepsake>(path`/reads/${idOrSlug}/keepsake`),
  });
}

/** Put a book on the club's want list, with a line on why. */
export function useAddWanted() {
  const api = useApi();
  return useWrite<{ clubId: string } & W.AddWantedInput>({
    write: ({ clubId, ...input }) => api.post(path`/clubs/${clubId}/want`, input),
    invalidates: ({ clubId }) => [keys.clubShelf(clubId)],
  });
}

function useRemoveWanted() {
  const api = useApi();
  return useWrite<{ clubId: string; bookId: string }>({
    write: ({ clubId, bookId }) => api.delete(path`/clubs/${clubId}/want/${bookId}`),
    invalidates: ({ clubId }) => [keys.clubShelf(clubId)],
  });
}

/** The people leading invite by username; the answer names who was invited and who was passed over. */
function useInvite() {
  const api = useApi();
  return useWrite<
    { readId: string; usernames: string[] },
    { invited: string[]; skipped: string[] }
  >({
    write: ({ readId, usernames }) => api.post(path`/reads/${readId}/invites`, { usernames }),
    invalidates: reads,
  });
}

/** "Invite by username": the box, and who the last sending reached. */
export function useInviteBox(readId: string) {
  const invite = useInvite();
  const [text, setText] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  const usernames = text.split(/[\s,]+/).filter(Boolean);
  return {
    text,
    setText,
    said,
    label: invite.pending ? "Inviting..." : "Invite",
    disabled: invite.pending || usernames.length === 0,
    error: invite.error,
    async send() {
      const done = await invite.run({ readId, usernames });
      if (!done) return;
      setText("");
      setSaid(
        [
          done.invited.length > 0 && `Invited ${done.invited.join(", ")}.`,
          done.skipped.length > 0 && `Could not invite ${done.skipped.join(", ")}.`,
        ]
          .filter(Boolean)
          .join(" "),
      );
    },
  };
}

/** What joining a read or a club asks: rules to agree to, the leader's questions; and, with a seat, the leader's welcome. */
export function useJoinAsks(idOrSlug: string, code?: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.reads, "joining", idOrSlug, code ?? ""],
    queryFn: () => api.get<W.JoinAsks>(path`/reads/${idOrSlug}/joining` + qs({ code })),
    retry: false,
    enabled,
  });
}

/** The asks as they load, or those that came with something else. */
export interface Asked {
  data: Pick<W.JoinAsks, "rules" | "questions"> | undefined;
  isError?: boolean;
}

/**
 * What was entered for the asks. `ready` is false until every question has an answer and the rules are agreed to, and while the asks
 * are still loading: the join button waits on it.
 */
export function useAnswers(loaded: Asked) {
  const asks = loaded.data;
  // Held against the words they were given to: rules or a question that change are agreed to and answered again.
  const [agreed, setAgreed] = useState<string | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const questions = asks?.questions ?? [];
  const rules = asks?.rules ?? null;
  const agree = rules !== null && agreed === rules;
  // By place as well as words: two questions may be worded alike.
  const keyOf = (question: string, at: number) => `${at} ${question}`;
  const answers = questions.map((question, i) => typed[keyOf(question, i)] ?? "");
  const input: W.JoinReadInput = {
    ...(questions.length > 0 && { answers, questions }),
    ...(rules && { agreeRules: agree, rules }),
  };
  return {
    rules,
    agree,
    setAgree: (on: boolean) => setAgreed(on ? rules : null),
    questions,
    answers,
    answer: (at: number, text: string) => setTyped({ ...typed, [keyOf(questions[at], at)]: text }),
    input,
    error: loaded.isError ? "What joining asks did not load. Try again in a moment." : null,
    ready: !!asks && (!rules || agree) && answers.every((a) => a.trim() !== ""),
  };
}

const NEW_MEMBER_MS = 14 * 86_400_000;

/**
 * The leader's welcome, for a new member until they close it. Closing is kept on the device, so it is offered only in a member's
 * first two weeks: a phone bought a year on does not welcome them again.
 */
export function useWelcome(id: string, joinedAt: number | null): string | null {
  const [now] = useState(() => Date.now());
  const isNew = joinedAt !== null && now - joinedAt < NEW_MEMBER_MS;
  const asks = useJoinAsks(id, undefined, isNew).data;
  return (isNew && asks?.welcome) || null;
}

/** The leader reopens a read they finished. */
export function useReopenRead() {
  const api = useApi();
  return useWrite<{ readId: string }, { read: W.ReadInfo }>({
    write: ({ readId }) => api.post(path`/reads/${readId}/reopen`),
    invalidates: reads,
  });
}

/** What a person the leaders muted is told; the moment it ends follows. */
export const MUTED = "The leaders muted you. You can read here, but not write, until";

/** Until when the leaders of the read or the club have muted this person; null when they may write. A mute that has run out still comes with its past time. */
export function useMutedUntil(seat: W.MySeat): number | null {
  const until = seat.mutedUntil ?? 0;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const left = until - Date.now();
    if (left <= 0) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(left, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [until, now]);
  return until > now ? until : null;
}

/** Everyone in a read or a club; `first` is the page that came with the club's own. */
export function useMembers(readId: string, first?: W.ReadPeoplePage) {
  const list = useReadPeople(readId);
  return {
    list,
    people: list.data?.pages.flatMap((p) => p.people) ?? first?.people ?? [],
  };
}

/**
 * A read's ratings as its page shows them: covered until the viewer has finished the book or asks (`reveal`). Null when there is
 * nothing to show: before the end there is nothing to rate, but one someone already shared still counts.
 */
export function useRatings(readId: string) {
  const [show, setShow] = useState(false);
  const ratings = useReadRatings(readId, show).data;
  if (!ratings) return null;
  const { mine, finished, count } = ratings;
  if (!finished && count === 0 && mine === null) return null;
  return {
    ...ratings,
    rates: finished || mine !== null,
    words: ratingsWords(ratings),
    reveal: () => setShow(true),
  };
}

/** The ratings readers shared with a read. `show` asks to see them before the viewer has finished the book. */
function useReadRatings(readId: string, show = false) {
  const api = useApi();
  return useSeededQuery({
    queryKey: [...keys.reads, "ratings", readId, show],
    queryFn: () => api.get<W.ReadRatings>(path`/reads/${readId}/ratings` + qs({ show: show && 1 })),
  });
}

/** The viewer's rating of the read's book, shared with the read or kept to themselves. */
export function useShareRating() {
  const api = useApi();
  return useWrite<W.ShareRatingInput & { readId: string }>({
    write: ({ readId, ...input }) => api.put(path`/reads/${readId}/rating`, input),
    invalidates: ({ readId }) => [[...keys.reads, "ratings", readId], keys.diary],
  });
}

/** Public clubs, the one talked in most lately first, narrowed by words or a genre (a slug of `GENRES`). */
export function useFoundClubs(query: { q?: string; genre?: string } = {}) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.reads, "clubs", "found", query.q ?? "", query.genre ?? ""],
    queryFn: () => api.get<{ clubs: W.BookClubCard[] }>(`/clubs${qs(query)}`),
  });
}

/** "For you": what is reading a book on the reader's shelf, and what the people they follow are in. `kind` picks clubs or reads. */
export function useForYou<K extends "clubs" | "reads">(kind: K) {
  const api = useApi();
  type Card = K extends "clubs" ? W.BookClubCard : W.ReadCard;
  return useQuery({
    queryKey: [...keys.reads, "for-you", kind],
    queryFn: () => api.get<W.ForYou<Card>>(path`/${kind}/for-you`),
  });
}

/** The readers who started this book in the last seven days, and this week's open read of it. */
export function useReadTogether(bookId: string) {
  const api = useApi();
  return useQuery({
    queryKey: [...keys.reads, "together", bookId],
    queryFn: () => api.get<W.ReadTogether>(path`/books/${bookId}/together`),
  });
}

/** Take a seat in this week's open read of the book, or start it. */
export function useStartTogether() {
  const api = useApi();
  return useWrite<{ bookId: string; timezone: string }, { id: string; slug: string | null }>({
    write: ({ bookId, timezone }) => api.post(path`/books/${bookId}/together`, { timezone }),
    invalidates: reads,
  });
}

/** A meeting's own page: what the members shared on the chapters it discusses, how many are ready, whose turn it is to host. */
export function useMeetingPrep<S extends W.MeetingPrep | undefined = undefined>(
  meetingId: string,
  seed?: S,
) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: [...keys.meetings, meetingId],
      queryFn: () => api.get<W.MeetingPrep>(path`/meetings/${meetingId}/prep`),
    },
    seed,
  );
}

/** "I'll host", or with `userId` the turn given to that member by someone who may change the meeting. */
export function useSetHost() {
  const api = useApi();
  return useWrite<{ meetingId: string; userId?: string }, { meeting: W.ReadMeeting }>({
    write: ({ meetingId, userId }) => api.post(path`/meetings/${meetingId}/host`, { userId }),
    invalidates: () => [keys.readPages],
  });
}

/** The want list's shelf and its three writes, the same on the web and the phone. */
export function useWantList(clubId: string) {
  const list = useClubShelf(clubId);
  return { list, add: useAddWanted(), remove: useRemoveWanted(), poll: useCreatePoll() };
}

/** What the web and phone want lists are told: whether the reader may add to it, and may start a poll from it. */
export type WantListProps = { clubId: string; canWrite: boolean; canPoll: boolean };
