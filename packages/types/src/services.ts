// Around a read: Today, money, uploads and releases, the AI helper, reports, the account (CONTRACT.md).
import type { BookRef, NextCursor, ProfileSummary, ReportReason, ReportTarget } from "./common";
import type { Locator } from "./reader";
import type {
  BookChapter,
  JoinReadInput,
  MyReadCard,
  ReadBookKind,
  ReadChapterItem,
  ReadPrice,
  ReadRef,
  ReadState,
  ReaderChapter,
  SeatRole,
} from "./reads";

// Today and notifications

export interface TodayRead {
  read: ReadRef & { book: BookRef };
  /** The newest open chapter; the first unfinished one when self-paced. */
  chapter: ReadChapterItem | null;
  /** The first open chapter not finished, when the reader is behind. */
  continueWith: ReadChapterItem | null;
  hasIntro: boolean;
  leaderNoteCount: number;
  behind: number;
  nextOpensAt: number | null;
  chaptersFinished: number;
  chapterCount: number;
  streak: number | null;
}

export interface TodayPage {
  reads: TodayRead[];
  /** Reads the viewer is invited to or still has to pay for. */
  waiting: MyReadCard[];
}

export type NotificationCategory =
  | "reads"
  | "club_replies"
  | "meetings"
  | "announcements"
  | "follows"
  | "reactions"
  | "club_activity"
  | "club_admin"
  | "milestones"
  | "messages";

export type ReadNotificationType =
  | "chapter_open"
  | "leader_note"
  | "read_starting"
  | "seat_confirmed"
  | "seat_approved"
  | "seat_invited"
  | "payment_problem"
  | "read_changed"
  | "chapter_not_ready"
  | "read_cancelled"; // codespell:ignore

/** A notification's `data`: where a tap goes. */
export interface NotificationTarget {
  readId?: string;
  /** The group a poll, meeting, announcement or reply is in: a read or a book club. */
  clubId?: string;
  chapterId?: string;
  threadId?: string;
  orderId?: string;
  /** A one-to-one conversation. */
  conversationId?: string;
  /** A page of the reader's own that no read or club leads to. */
  page?: "payouts" | "admin/reports";
}

export interface ReadNotificationPrefs {
  categories: Partial<Record<NotificationCategory, boolean>>;
  /** What an email's one-click unsubscribe turns off, leaving push as it is. */
  emailCategories: Partial<Record<NotificationCategory, boolean>>;
  /** Email copies even with push on; people with no push token always get them. */
  emailCopies: boolean;
  /** HH:MM in the reader's timezone. */
  dailyAt: string;
  quietHours: { start: string; end: string } | null;
}

/** What `MyProfile` gains. */
export interface ReadProfileFields {
  adultConfirmedAt: number | null;
  /** One-to-one messages are on for this reader (PUT /me/messages). Never true before `adultConfirmedAt`. */
  messagesOn: boolean;
  /** Where Plus was bought, so settings opens the right place to manage it. Null can also be a Plus from before orders were kept: whether the reader has Plus is `subscriptionTier`, never this. */
  plusFrom: "web" | "apple" | "google" | null;
  /** Store countries, by each store's own code (three letters from Apple, two from Google Play), where the phone may sell Plus in the app; the phone compares the store's country to it before showing any way to buy. */
  plusInAppRegions: string[];
  /** Store countries where the phone may show a seat's price and a link to the read's page on the website, where seats are sold. Anywhere else it shows neither. */
  seatLinkRegions: { ios: string[]; android: string[] };
  /** Each store's product ids for the monthly and yearly Plus, as RevenueCat reports them, so they are not fixed in the app. */
  plusProducts: Record<"ios" | "android", { monthly: string; yearly: string }>;
  notificationPrefs: ReadNotificationPrefs;
}

export interface RegisterPushInput {
  /** The Expo push token, as today. */
  token: string;
  platform: "ios" | "android";
}

// Money

export type OrderStatus =
  | "pending"
  | "paid"
  | "past_due"
  | "cancelled" // codespell:ignore
  | "refunded"
  | "disputed"
  | "expired";

export interface Order {
  id: string;
  /** "gift" is a seat for someone else, "ticket" a meeting's price or a share of its cost, "give" a donation, "book" a finished ebook. */
  kind: "seat" | "plus" | "gift" | "ticket" | "give" | "book";
  readId: string | null;
  /** The meeting a ticket is for. */
  meetingId: string | null;
  /** The ebook bought. Its text opens at /read/:slug, and its EPUB is at GET /releases/:id/epub. */
  book: BookRef | null;
  /** Who took the payment: a card on the website, or a phone's app store. */
  provider: "stripe" | "apple" | "google";
  /** The store took the money for something that had ended by then: the buyer asks the store for it back. An "expired" store order without this may still be paid. */
  storeOwesRefund: boolean;
  /** The price of one seat, or of Plus for its period. */
  price: Omit<ReadPrice, "kind"> & { kind: ReadPrice["kind"] | "annual" | "share" };
  /** More than one only for a class's block of seats. */
  seatCount: number;
  status: OrderStatus;
  refundedCents: number;
  /** What a refund asked for now would return; 0 when the rule no longer allows one. */
  refundableCents: number;
  /** A monthly seat: when the paid time ends, and whether it stops there. */
  periodEnd: number | null;
  endsAtPeriodEnd: boolean;
  createdAt: number;
}

/** A seat someone paid for as a gift. `code` opens it at /gifts/:code until it is claimed, then it is null. */
export interface Gift {
  order: Order;
  code: string | null;
}

/**
 * PUT /meetings/:id/money. A ticket is `priceCents` alone. A shared cost is `costCents`, the whole cost, with `priceCents` as what
 * each person pays toward it. Null or absent clears.
 */
export interface MeetingMoneyInput {
  priceCents?: number | null;
  costCents?: number | null;
  costNote?: string | null;
}

/** A meeting's money, shown to every member: a ticket price, or a cost the people coming share, what it was for and each one's share. */
export interface MeetingMoney {
  priceCents: number | null;
  costCents: number | null;
  costNote: string | null;
  /** What the viewer would pay now: the ticket, or their share, which is no more than what is left of the cost. 0 once it is covered. */
  dueCents: number;
  /** What has been paid so far, less refunds. */
  paidCents: number;
  /** Who has paid. */
  paidBy: string[];
  myOrderId: string | null;
}

/** The age range the phone's app store declares for the reader; a bound the store did not give is null. Foxing stores no age. */
export interface AgeSignalInput {
  source: "apple" | "google";
  lowerBound: number | null;
  upperBound: number | null;
}

/** The seat's choices are taken before payment, so they survive the trip to Stripe. */
export interface SeatCheckoutInput extends JoinReadInput {
  /** Required for a link-only read. */
  code?: string;
  /** A class: how many seats its leader is buying. */
  seatCount?: number;
  /** A class paid by a school: who Stripe sends the invoice to, instead of a card checkout. Its ZIP code decides the sales tax. */
  invoice?: { payerName: string; payerEmail: string; payerZip: string };
}

export interface CheckoutResult {
  url: string;
  orderId: string;
}

/**
 * The answer to the same requests made with `?store=apple` or `?store=google` by a phone app: no page to open, but the store
 * product to buy. The order is paid when the store's report of the sale arrives; the app polls GET /orders/:id as the web does.
 */
export interface StoreCheckoutResult {
  orderId: string;
  productId: string;
}

export interface LeaderAccount {
  status: "none" | "incomplete" | "enabled" | "restricted";
  payoutsEnabled: boolean;
  country: string | null;
  currency: string | null;
}

export interface LeaderPayouts {
  currency: string;
  balanceCents: number;
  payouts: { id: string; amountCents: number; status: string; arrivesAt: number }[];
  nextCursor: NextCursor;
}

export interface ReadEarnings {
  currency: string;
  paidSeats: number;
  grossCents: number;
  cardFeeCents: number;
  foxingFeeCents: number;
  /** What readers were given back, in full. The leader's part of it is in `takenBackCents`. */
  refundedCents: number;
  /** Of `grossCents`: payments that came in after their card had first failed, less what was given back of them. */
  recoveredCents: number;
  /** Payments whose share has not reached the leader yet. */
  unsettledCents: number;
  /** What refunds took back from the leader: their share, the card fee on it, and Stripe's fee for a dispute the buyer won. */
  takenBackCents: number;
  /** The leader's share: gross, less the two fees, the unsettled and the taken back. */
  netCents: number;
  /** `refundableCents` is what the leader could give back now. */
  orders: (Order & { buyer: ProfileSummary | null })[];
  nextCursor: NextCursor;
}

// Books readers bring, and releases

export type FileStatus = "preparing" | "ready" | "failed";

/** POST /uploads answers with this at once; the file is unpacked in the background. */
export interface UploadItem {
  bookId: string;
  slug: string;
  title: string | null;
  status: FileStatus;
  /** Why it failed, to show the reader. */
  problem: string | null;
  aiAllowed: boolean;
  createdAt: number;
}

export interface AiAllowedInput {
  aiAllowed: boolean;
}

export type RightsBasis = "own_work" | "licensed" | "public_domain";

export interface RightsInput {
  basis: RightsBasis;
  statement: string;
}

export interface ReleaseCard {
  book: BookRef;
  chaptersReady: number;
  chapterCount: number;
  reads: ReadRef[];
  withdrawnAt: number | null;
}

/** GET /releases/:id, where the id is the book's. */
export interface ReleasePage extends ReleaseCard {
  description: string | null;
  language: string;
  aiAllowed: boolean;
  rights: RightsInput & { statedAt: number };
  /** The writer has said the book is not in Amazon's KDP Select, which allows it nowhere else. Asked before a read or the page. */
  notInSelect: boolean;
  /** Other people may pick the book for a read; its text still opens only as the writer's page gives it. */
  openToClubs: boolean;
  /** How it opens on the writer's page; null when it is not there. */
  onPage: { freeChapters: number; freeAfterDays: number | null; priceCents: number | null } | null;
  /** Per chapter id, the day it opens to members on the writer's page; null when none is set. */
  opensAt: Record<string, number | null>;
  chapters: BookChapter[];
  /** An imported EPUB still being split. */
  importStatus: FileStatus | null;
  importProblem: string | null;
}

export interface CreateReleaseInput {
  title: string;
  /** The writer's name on the book; omitted takes the profile's. */
  author?: string;
  description?: string;
  language: string;
  coverUrl?: string;
  aiAllowed: boolean;
  rights: RightsInput;
}

export type UpdateReleaseInput = Partial<
  CreateReleaseInput & { notInSelect: boolean; openToClubs: boolean }
>;

/** Foxing's form and Carrel both send this; a DOCX goes as the raw body, with the other fields in the query. */
export interface PutReleaseChapterInput {
  /** Omitted adds a chapter at the end; given, replaces that chapter's text. */
  chapterId?: string;
  title: string;
  format: "markdown" | "html";
  content: string;
  status: BookChapter["status"];
}

/** The chapter's cleaned text, for the writer to edit or a co-leader to read early. */
export interface ReleaseChapterText {
  chapter: BookChapter;
  html: string;
}

/** GET /books/:id/reader. The file is GET /books/:id/file on the phone, /reader-assets/<slug>/ on the web. */
export interface BookReaderPage {
  book: BookRef & {
    language: string;
    kind: ReadBookKind | "upload";
    aiAllowed: boolean;
    /** Changes when the file does: the ETag of GET /books/:id/file. */
    fileVersion: string;
  };
  initialLocator: Locator | null;
  /** Every chapter's title; the files hold only those open to this viewer. */
  chapters: BookChapter[];
  progress: ReaderChapter[];
  /** The viewer's active seats in reads of this book. */
  reads: (ReadRef & { role: SeatRole; chapters: ReadChapterItem[] })[];
}

// The AI helper and the dictionary

export type CompanionAction =
  | "passage_analysis"
  | "plain_english"
  | "chat"
  | "story_so_far"
  | "character_map"
  | "word_lookup"
  | "discussion_starter"
  | "bilingual_paragraph";

/** The server works out the chapter, what was read and the leader's notes. */
export interface CompanionRequest {
  action: CompanionAction;
  bookId: string;
  /** Whose leader notes to use, and required for discussion_starter. */
  readId?: string;
  /** discussion_starter only: the leader's draft may be for any chapter. */
  forChapterId?: string;
  /** discussion_starter only: the first chapter, when the questions cover a run that ends at forChapterId (a meeting). */
  fromChapterId?: string;
  threadId?: string;
  message?: string;
  selection?: { text: string; locator?: Locator };
  targetLanguage?: string;
}

/** The `done` event of the answer's stream. */
export interface CompanionDone {
  threadId: string;
  /** The stored answer, so the reader can report it (ReportInput targetType "ai_answer"). */
  messageId: string;
  nearLimit: boolean;
}

/** One stored summary per chapter and version of its text. Server and model only; no endpoint returns it. */
export interface ChapterDigest {
  chapterId: string;
  textHash: string;
  summary: string;
  characters: { name: string; description: string }[];
}

export interface DictionarySense {
  partOfSpeech: string;
  definition: string;
  example: string | null;
}

export interface DictionaryEntry {
  word: string;
  language: string;
  senses: DictionarySense[];
  /**
   * The entries shown with this one, in order: the words it is a form or old spelling of ("foxes": fox; "leaves":
   * leaf, leave) and the selection's other spelling ("But": the surname). `url` is each one's own source page.
   */
  related: { word: string; url: string; senses: DictionarySense[] }[];
  credit: { source: string; license: string; url: string };
}

// Safety

export interface ReportInput {
  targetType: ReportTarget;
  targetId: string;
  reason: ReportReason;
  note?: string;
}

/** A report in the leader's queue. Who sent it is not said, nor the note they wrote, which could give them away. */
export interface ReadReport {
  id: string;
  targetType: ReportInput["targetType"];
  targetId: string;
  reason: ReportReason;
  /** The text as it was when reported. */
  reportedText: string | null;
  reported: ProfileSummary | null;
  createdAt: number;
  /** Nobody reported it: Foxing's screen held it before anyone else saw it, and it waits for this answer. */
  held?: boolean;
}

export interface ReadReportsPage {
  reports: ReadReport[];
  nextCursor: NextCursor;
}

export interface CloseReadReportInput {
  action: "remove" | "dismiss";
}

export interface AdminReport extends ReadReport {
  note: string | null;
  reporter: ProfileSummary | null;
  read: ReadRef | null;
}

export interface CloseAdminReportInput {
  action: "remove" | "suspend" | "dismiss";
}

// Account

/** GET /account/reads: what deleting the account does to each read the person leads. */
export interface AccountRead {
  read: ReadRef;
  state: ReadState;
  isPaid: boolean;
  /** `keep` is a finished read of the leader's own release: nothing to hand over or cancel, and it goes with the account. */
  outcome: "hand_over" | "cancel" | "keep";
  /** Who may take it over; empty when nobody may. */
  candidates: { userId: string; name: string; role: SeatRole }[];
  suggested: string | null;
  refundCents: number;
}

export interface DeleteAccountInput {
  /** Read id to its new leader, or null to cancel the read with refunds. */
  successors: Record<string, string | null>;
}
