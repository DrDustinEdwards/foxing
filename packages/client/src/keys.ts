// Every cache key in one place, so a write can name exactly what it changed.
// Keys are prefixes: invalidating ["reads"] refetches every read view.

export const keys = {
  me: ["me"] as const,
  usernameAvailable: (name: string) => ["me", "username", name] as const,
  accountClubs: ["me", "clubs"] as const,
  amountDue: ["me", "due"] as const,
  onboarding: ["me", "onboarding"] as const,
  orders: ["orders"] as const,
  order: (id: string) => ["orders", id] as const,
  leader: ["leader"] as const,
  earnings: ["earnings"] as const,
  library: ["library"] as const,
  /** One status of the library, under each order it is shown in. */
  libraryShelf: (status: string) => ["library", "shelf", status] as const,
  libraryStatuses: ["library", "statuses"] as const,
  myBook: (bookId: string) => ["library", "book", bookId] as const,
  shelves: ["shelves"] as const,
  shelf: (id: string) => ["shelves", id] as const,
  goals: ["goals"] as const,
  streak: ["streak"] as const,
  vocabulary: ["vocabulary"] as const,
  dictionary: (language: string, word: string) => ["dictionary", language, word] as const,
  notifications: ["notifications"] as const,
  notificationPages: ["notifications", "pages"] as const,
  today: ["today"] as const,
  reads: ["reads"] as const,
  readsIndex: ["reads", "index"] as const,
  readsList: (query: object) => ["reads", "list", query] as const,
  readPages: ["reads", "page"] as const,
  /** Under the read pages: an answer, a finished chapter or "Show me anyway" rereads a meeting's page too. */
  meetings: ["reads", "page", "meeting"] as const,
  /** Every chapter page of every read: a note or a finished chapter changes what they show. */
  readChapters: ["reads", "chapter"] as const,
  readPage: (idOrSlug: string, code?: string) => ["reads", "page", idOrSlug, code ?? ""] as const,
  readPeople: (readId: string, status?: string) =>
    ["reads", "people", readId, status ?? ""] as const,
  readEmails: (readId: string) => ["reads", "emails", readId] as const,
  readReports: (readId: string) => ["reads", "reports", readId] as const,
  /**
   * Book clubs sit under reads: a seat taken, left or approved with a club's id rereads the club too. A club's page is among the read
   * pages, so its threads, polls and meetings are reread and patched by the same writes.
   */
  bookClubsIndex: ["reads", "clubs", "index"] as const,
  bookClubPage: (idOrSlug: string, code?: string) =>
    ["reads", "page", "club", idOrSlug, code ?? ""] as const,
  clubShelf: (clubId: string) => ["reads", "page", "shelf", clubId] as const,
  /** A book's forum is among the read pages too: a thread started there rereads it. */
  bookForum: (bookIdOrSlug: string) => ["reads", "page", "forum", bookIdOrSlug] as const,
  /** Writers' pages sit under reads too: a membership joined, paid or left is a seat. */
  writers: ["reads", "writers"] as const,
  writersIndex: ["reads", "writers", "index"] as const,
  myWriterPage: ["reads", "writers", "me"] as const,
  writer: (username: string) => ["reads", "writers", "page", username] as const,
  feed: ["feed"] as const,
  profiles: ["profiles"] as const,
  profile: (username: string) => ["profiles", username] as const,
  diary: ["diary"] as const,
  people: ["people"] as const,
  peopleList: (list: string) => ["people", list] as const,
  blocks: ["blocks"] as const,
  messages: ["messages"] as const,
  lists: ["lists"] as const,
  myLists: ["lists", "mine"] as const,
  recap: (year: number) => ["recap", year] as const,
  list: (id: string) => ["lists", id] as const,
  allAnnotations: ["annotations"] as const,
  annotations: (bookId: string) => ["annotations", bookId] as const,
  allMyAnnotations: ["annotations", "mine"] as const,
  myAnnotations: (types: string) => ["annotations", "mine", types] as const,
  stats: ["stats"] as const,
  discover: ["books", "discover"] as const,
  browse: (query: CatalogQuery) => ["books", "browse", query] as const,
  search: (q: string) => ["books", "search", q] as const,
  elsewhere: (q: string) => ["books", "elsewhere", q] as const,
  book: (idOrSlug: string) => ["books", "page", idOrSlug] as const,
  readerPages: ["books", "reader"] as const,
  readerPage: (idOrSlug: string) => ["books", "reader", idOrSlug] as const,
  chapters: (bookId: string) => ["books", "chapters", bookId] as const,
  listings: ["listings"] as const,
  author: (slug: string) => ["authors", slug] as const,
  recommendations: ["recommendations"] as const,
  botm: ["botm"] as const,
  journal: ["journal"] as const,
  journalPost: (slug: string) => ["journal", slug] as const,
  announcements: ["announcements"] as const,
  awards: ["awards"] as const,
  award: (slug: string) => ["awards", slug] as const,
  picks: ["picks"] as const,
  pickClub: (slug: string) => ["picks", slug] as const,
  releases: ["releases"] as const,
  release: (id: string) => ["releases", "page", id] as const,
  releaseChapter: (id: string, chapterId: string) =>
    ["releases", "chapter", id, chapterId] as const,
};

export interface CatalogQuery {
  subject?: string;
  era?: string;
  length?: string;
  sort?: "awards" | "title" | "year-desc" | "year-asc";
  page?: number;
}
