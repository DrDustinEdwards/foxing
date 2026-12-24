export * as profilesRepo from "./profiles";
export type * from "./profiles";

// Catalog reads are namespaced (catalogRepo.getBookBySlug, ...) so function names do not collide; types are re-exported flat.
export * as catalogRepo from "./catalog";
export type * from "./catalog";

export * as libraryRepo from "./library";
export type { LibraryEntry, SignalBook, UserBook, CustomShelf, VocabularyEntry } from "./library";

export * as goalsRepo from "./goals";
export type { ReadingGoal, ReadingStreak } from "./goals";

export * as annotationsRepo from "./annotations";
export type { Annotation, AnnotationCard } from "./annotations";

export * as readerSocialRepo from "./reader-social";
export type { PopularRow } from "./reader-social";

export * as companionRepo from "./companion";
export type { CompanionThread, CompanionMessageRow, BookAiCacheRow } from "./companion";

export * as boughtRepo from "./bought";
export * as ordersRepo from "./orders";
export * as disputesRepo from "./disputes";
export * as leftLeadersRepo from "./left-leaders";
export * as paymentsRepo from "./payments";
export * as plusRepo from "./plus";
export type { Order, OrderPayment, LeaderAccountRow } from "./orders";

export * as clubsRepo from "./clubs";
export { sitemapClubs } from "./club-finder";
export type {
  Club,
  ClubMember,
  ClubThread,
  ClubPost,
  ClubPoll,
  ClubPollVote,
  ClubMeeting,
  ClubMeetingRsvp,
} from "./clubs";

export * as readsRepo from "./reads";

export * as socialRepo from "./social";
export type { ReadingList, ReadingListBook, ActivityEvent } from "./social";

export * as keptRecordsRepo from "./kept-records";
export * as reportCopiesRepo from "./report-copies";
export * as safetyRepo from "./safety";
export * as dictionaryRepo from "./dictionary";

export * as diaryRepo from "./diary";
export type { DiaryEntry } from "./diary";

export * as reactionsRepo from "./reactions";
export type { Reaction } from "./reactions";

export * as recapRepo from "./recap";
export type { FinishedBook } from "./recap";

export * as syncRepo from "./sync";
export type { SyncAdapter } from "./sync";

export * as pushRepo from "./push";
export type { PushToken, DeliveryContext } from "./push";

export * as notificationsRepo from "./notifications";
export type { Notification } from "./notifications";

export * as adminRepo from "./admin";
export type {
  AdminStats,
  AdminUserRow,
  AdminBookRow,
  AdminBotmRow,
  AdminPickRow,
  AdminClubRow,
  Announcement,
  AuditRow,
} from "./admin";

export * as journalMediaRepo from "./journal-media";
export * as renderMemoRepo from "./render-memo";
