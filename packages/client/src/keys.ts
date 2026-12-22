// Every cache key in one place, so a write can name exactly what it changed.
// Keys are prefixes: invalidating ["clubs"] refetches every club view.

export const keys = {
  me: ["me"] as const,
  usernameAvailable: (name: string) => ["me", "username", name] as const,
  accountClubs: ["me", "clubs"] as const,
  onboarding: ["me", "onboarding"] as const,
  orders: ["orders"] as const,
  order: (id: string) => ["orders", id] as const,
  leader: ["leader"] as const,
  earnings: ["earnings"] as const,
  library: ["library"] as const,
  myBook: (bookId: string) => ["library", "book", bookId] as const,
  shelves: ["shelves"] as const,
  shelf: (id: string) => ["shelves", id] as const,
  goals: ["goals"] as const,
  streak: ["streak"] as const,
  vocabulary: ["vocabulary"] as const,
  dictionary: (language: string, word: string) => ["dictionary", language, word] as const,
  notifications: ["notifications"] as const,
  today: ["today"] as const,
  clubs: ["clubs"] as const,
  clubsIndex: ["clubs", "index"] as const,
  clubPages: ["clubs", "page"] as const,
  clubPage: (idOrSlug: string) => ["clubs", "page", idOrSlug] as const,
  threads: ["clubs", "thread"] as const,
  thread: (id: string) => ["clubs", "thread", id] as const,
  feed: ["feed"] as const,
  profiles: ["profiles"] as const,
  profile: (username: string) => ["profiles", username] as const,
  diary: ["diary"] as const,
  people: ["people"] as const,
  blocks: ["blocks"] as const,
  lists: ["lists"] as const,
  myLists: ["lists", "mine"] as const,
  recap: (year: number) => ["recap", year] as const,
  list: (id: string) => ["lists", id] as const,
  suggest: (q: string) => ["suggest", q] as const,
  allAnnotations: ["annotations"] as const,
  annotations: (bookId: string) => ["annotations", bookId] as const,
  allMyAnnotations: ["annotations", "mine"] as const,
  myAnnotations: (types: string) => ["annotations", "mine", types] as const,
  stats: ["stats"] as const,
  discover: ["books", "discover"] as const,
  browse: (query: CatalogQuery) => ["books", "browse", query] as const,
  search: (q: string, query: CatalogQuery) => ["books", "search", q, query] as const,
  book: (idOrSlug: string) => ["books", "page", idOrSlug] as const,
  readerPages: ["books", "reader"] as const,
  readerPage: (idOrSlug: string) => ["books", "reader", idOrSlug] as const,
  chapters: (bookId: string) => ["books", "chapters", bookId] as const,
  listings: ["listings"] as const,
  author: (slug: string) => ["authors", slug] as const,
  recommendations: ["recommendations"] as const,
  botm: ["botm"] as const,
  journal: ["journal"] as const,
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
  sort?: "title" | "year-desc" | "year-asc";
  page?: number;
}
