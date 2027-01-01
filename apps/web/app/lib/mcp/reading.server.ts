// What the connector's tools stand on: the book a reader means, and how far they have read it. The place is what keeps an outside AI
// from giving the story away, so every answer about a book carries it (`about`).
import {
  bookChapterList,
  bookKind,
  catalogRepo,
  type createDb,
  finishedChapterIds,
  libraryRepo,
  savedPlace,
  titleNames,
  views,
} from "@foxing/core";
import type { BookChapter, ElsewhereBook, MyBookState } from "@foxing/types";
import { SITE_ORIGIN } from "../origins";

export interface ToolContext {
  db: ReturnType<typeof createDb>;
  env: Env;
  userId: string;
  timezone: string | null;
  /** Foxing's own API as this connection: its limits, its list of what a connection may do, and its private-only notes and stars. */
  api: <T>(method: "GET" | "PUT" | "POST", path: string, body?: unknown) => Promise<T>;
}

/** Words for the AI to pass on or act on: never a fault of ours. */
export class ToolProblem extends Error {}

export type Book = NonNullable<Awaited<ReturnType<typeof catalogRepo.getBookById>>>;
type Named = { title: string; author: string };

export const bookUrl = (slug: string) => `${SITE_ORIGIN}/books/${slug}`;
const chapterUrl = (slug: string, id: string) =>
  `${SITE_ORIGIN}/read/${slug}?chapter=${encodeURIComponent(id)}`;

const bare = (title: string) => titleNames(title).map((name) => name.replace(/^(the|an?) /, ""));

function named<B extends Named>(books: B[], title: string, author?: string): B[] {
  const by = author && titleNames(author)[0]?.split(" ").pop();
  const [said] = bare(title);
  return books.filter(
    (b) =>
      bare(b.title).includes(said) && (!by || titleNames(b.author)[0]?.split(" ").includes(by)),
  );
}

const which = (title: string, books: (Named & { id: string })[]) =>
  new ToolProblem(
    `More than one book is called "${title}". Ask the reader which one, then send its id as book: ${books
      .slice(0, 6)
      .map((b) => `${b.title} by ${b.author} (${b.id})`)
      .join("; ")}.`,
  );

/** Open Library's books for a search. Its answer is a help: a search goes on without it. */
export const elsewhere = async (ctx: ToolContext, q: string) =>
  (await ctx.api<{ books: ElsewhereBook[] }>("GET", `/search/elsewhere?q=${encodeURIComponent(q)}`))
    .books;

/**
 * The book the reader means, by id, address, or title: on their shelves first, then in Foxing. With `shelve`, one Foxing does not
 * have is found on Open Library and put on that shelf, so a page of any book can be written down in one step.
 */
export async function findAskedBook(
  ctx: ToolContext,
  said: string,
  author?: string,
  shelve?: string,
): Promise<Book> {
  const { db, userId } = ctx;
  const byId = async (id: string) => {
    const book = await catalogRepo.getBookByIdOrSlug(db, id, userId);
    if (!book) throw new ToolProblem("Foxing no longer has that book. Search for it again.");
    return book;
  };
  const workKey = /^OL\d{1,12}W$/.exec(said)?.[0];
  const direct = workKey ? null : await catalogRepo.getBookByIdOrSlug(db, said, userId);
  if (direct?.id === said) return direct;

  if (!workKey) {
    const shelf = await libraryRepo.shelfTitles(db, userId);
    let mine = named(shelf, said, author);
    // Of two copies of one title, the one being read is meant.
    if (mine.length > 1) {
      const reading = mine.filter((b) => b.status === "reading");
      if (reading.length === 1) mine = reading;
    }
    if (mine.length > 1) throw which(said, mine);
    if (mine.length === 1) return byId(mine[0].id);
    if (direct) return direct;

    const found = await catalogRepo.searchCatalog(db, author ? `${said} ${author}` : said, {
      shared: true,
      pageSize: 24,
    });
    const ours = named(found.books, said, author);
    if (ours.length > 1) throw which(said, ours);
    if (ours.length === 1) return byId(ours[0].id);
  }
  if (!shelve)
    throw new ToolProblem(
      `"${said}" is not on the reader's shelves or in Foxing's library under that title. Use search_books to find it.`,
    );

  let key = workKey;
  if (!key) {
    const works = await elsewhere(ctx, author ? `${said} ${author}` : said);
    const same = named(works, said, author);
    if (same.length > 1 && !author)
      throw which(
        said,
        same.map((w) => ({ ...w, id: w.key })),
      );
    key = same[0]?.key;
  }
  if (!key)
    throw new ToolProblem(
      `Foxing could not find "${said}". Check the title and the author with the reader, or try search_books.`,
    );
  const { slug } = await ctx.api<{ slug: string }>("POST", "/library/elsewhere", {
    key,
    status: shelve,
  });
  return byId(slug);
}

export interface Place {
  book: Book;
  my: MyBookState;
  kind: ReturnType<typeof bookKind>;
  /** The chapters of the story in order; empty for a book Foxing holds no text for. */
  chapters: BookChapter[];
  finished: Set<string>;
  /** Where in `chapters` the reader is: the first not read to its end. `chapters.length` once all are; 0 before the first page. */
  next: number;
  done: boolean;
}

export async function placeIn(ctx: ToolContext, book: Book): Promise<Place> {
  const { db, env, userId } = ctx;
  const kind = bookKind(book);
  const inFoxing = kind !== "listing";
  const [my, list, finished, saved] = await Promise.all([
    views.myBook(db, userId, book.id),
    inFoxing ? bookChapterList(db, env.MEDIA, userId, book) : null,
    inFoxing ? finishedChapterIds(db, userId, book.id) : new Set<string>(),
    inFoxing ? savedPlace(db, userId, book.id) : null,
  ]);
  const all = list?.chapters ?? [];
  const chapters = all.filter((c) => c.isBody);
  let next = 0;
  if (saved) {
    // A saved place can be in the front matter: the next chapter of the story is then the first one after it.
    const at = all.findIndex((c) => c.id === saved.chapter.id);
    const after = new Set(all.slice(0, at).map((c) => c.id));
    next = chapters.filter((c) => after.has(c.id)).length;
    if (chapters[next]?.id === saved.chapter.id && finished.has(saved.chapter.id)) next += 1;
  }
  return { book, my, kind, chapters, finished, next, done: my.status === "finished" };
}

const ROUGH = "Page numbers differ between editions.";

/** How far the reader has read, in words. */
export function placeWords({ book, my, chapters, next, done }: Place): string {
  if (done) return "Finished.";
  if (my.status === null)
    return "Not on the reader's shelves, so Foxing does not know their place.";
  const pct = Math.round(my.progressPct);
  if (chapters.length > 0) {
    if (next === 0 && pct === 0 && my.status !== "reading")
      return `Not started. It has ${chapters.length} chapters.`;
    const at = chapters[next];
    return at
      ? `At "${at.title}", number ${next + 1} of ${chapters.length} chapters, ${pct}% of the way through.`
      : `Every chapter is read (${chapters.length}).`;
  }
  if (pct === 0) return my.status === "reading" ? "At the start." : "Not started.";
  if (my.format === "audiobook" && my.audioMinutes)
    return `${Math.round((my.progressPct / 100) * my.audioMinutes)} of ${my.audioMinutes} minutes (${pct}%).`;
  const pages = my.pageCountOverride ?? book.pageCount;
  return pages
    ? `Page ${Math.round((my.progressPct / 100) * pages)} of ${pages} (${pct}%). ${ROUGH}`
    : `${pct}% of the way through.`;
}

const KEEP_TO_PLACE =
  "The reader has not read past this place. Do not mention events, deaths, reveals, or what becomes of anyone after it, unless they ask for that spoiler. Asking who someone is or what happens to them is not asking for a spoiler: answer up to this place and offer to tell the rest. One yes covers what they asked, not the rest of the book. If you are not sure whether something happens before this place, say so instead of guessing.";
const FREE_TO_TELL = "The reader has finished this book, so all of it may be talked about.";
const ASK_FIRST =
  "Foxing does not know how much of this book the reader has read. Ask before giving anything away.";

export const spoilerRule = ({ done, my }: Place) =>
  done ? FREE_TO_TELL : my.status === null ? ASK_FIRST : KEEP_TO_PLACE;

/** What every answer about a book says. */
export function about(place: Place) {
  const { book, my, chapters, next, done, kind } = place;
  const at = chapters[next];
  return {
    id: book.id,
    title: book.title,
    author: book.author,
    shelf: my.status,
    place: placeWords(place),
    spoiler_rule: spoilerRule(place),
    link: bookUrl(book.slug),
    ...(at &&
      !done && {
        next_chapter: {
          number: next + 1,
          title: at.title,
          minutes: at.minutes,
          link: chapterUrl(book.slug, at.id),
        },
      }),
    free_to_read_on_foxing: kind === "classic",
  };
}

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };
function numberOf(word: string): number | null {
  if (/^\d+$/.test(word)) return Number(word);
  if (!/^[ivxlc]+$/.test(word)) return null;
  const n = Array.from(word).map((r) => ROMAN[r]);
  return n.reduce((sum, v, i) => sum + (v < (n[i + 1] ?? 0) ? -v : v), 0);
}
/** A title that numbers something other than a chapter. */
const PART_WORD = /^\W*(letter|canto|book|act|part|stave)\b/i;
/** The number a chapter's title gives it: "Chapter IX", "CHAPTER 9. The Storm", "XII", "3. A Wedding". */
function titleNumber(title: string): number | null {
  const words = (titleNames(title)[0] ?? "").split(" ");
  const chapter = words.indexOf("chapter");
  const at =
    chapter >= 0 ? chapter : words.findIndex((w) => /^(letter|canto|book|act|part|stave)$/.test(w));
  return numberOf(words[at + 1] ?? "");
}

/** Where in the book the chapter a reader names is: "9", "Chapter IX", "Letter 2", its title, or "#34", the 34th in the book. */
export function chapterNamed({ chapters }: Place, said: string): number {
  const none = new ToolProblem(
    `Foxing finds no "${said}" in this book. It has ${chapters.length} chapters. Send "#" and a number to count from its first one.`,
  );
  const counted = /^#\s*(\d+)$/.exec(said.trim());
  if (counted) {
    const at = Number(counted[1]) - 1;
    if (!chapters[at]) throw none;
    return at;
  }
  const wanted = titleNames(said)[0] ?? "";
  const whole = chapters.flatMap((c, i) => (titleNames(c.title)[0] === wanted ? [i] : []));
  if (whole.length === 1) return whole[0];
  const number = numberOf(wanted) ?? titleNumber(said);
  let hits = whole;
  if (hits.length === 0 && number !== null) {
    hits = chapters.flatMap((c, i) => (titleNumber(c.title) === number ? [i] : []));
    // "3" is Frankenstein's Chapter 3, not its Letter 3.
    const plain = hits.filter((i) => !PART_WORD.test(chapters[i].title));
    if (plain.length === 1 && !PART_WORD.test(said)) hits = plain;
    // A book whose chapters carry no numbers is counted from its first.
    if (hits.length === 0 && chapters[number - 1]) hits = [number - 1];
  }
  if (hits.length === 0 && wanted.length > 3)
    hits = chapters.flatMap((c, i) => (titleNames(c.title)[0]?.includes(wanted) ? [i] : []));
  if (hits.length === 1) return hits[0];
  if (hits.length === 0) throw none;
  // The titles stay out of it: some of these may be ahead of the reader.
  throw new ToolProblem(
    `This book has more than one "${said}". They are ${hits
      .slice(0, 12)
      .map((i) => `#${i + 1}`)
      .join(", ")} of its ${chapters.length} chapters. Ask the reader which part they are in.`,
  );
}
