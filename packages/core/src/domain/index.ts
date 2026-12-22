import * as releaseBooks from "./release-books";
import * as releaseChapters from "./release-chapters";
import * as releaseFiles from "./release-files";
export * from "./account";
export * from "./onboarding";
export * from "./text";
export * from "./word-filter";
export * as annotationsDomain from "./annotations";
export { resolveDefaultAnnotationVisibility } from "./annotations";
export * as readerAnnotationsDomain from "./reader-annotations";
export { loadReaderAnnotations, computeGate, annotationPct } from "./reader-annotations";
export type {
  ReaderAnnotationsResult,
  ResolvedOther,
  ResolvedComment,
  ReaderMine,
  PopularHighlight,
  OtherLayer,
  Gate,
  LoadReaderAnnotationsOptions,
} from "./reader-annotations";
export * as libraryDomain from "./library";
export { changeBookStatus } from "./library";

export * from "./errors";
export { addUpload, removeUpload, uploadFilesOf, UPLOAD_MAX_BYTES } from "./uploads";
export * as readsDomain from "./reads";
export * as seatsDomain from "./seats";
export type { SeatBilling } from "./club-guards";
export { noBilling, requireActive, requireLeader } from "./club-guards";
export * as clubsDomain from "./clubs";
export * as clubPollsMeetingsDomain from "./club-polls-meetings";
export type { LiveMessage } from "./clubs";

export * as socialDomain from "./social";
export { resolveFeed } from "./social";
export type { FeedItem, FeedPage, FeedInputs } from "./social";
export * as diaryDomain from "./diary";
export * as reactionsDomain from "./reactions";
export * as recapDomain from "./recap";
export type { Recap, RecapBook } from "./recap";

export * as recommendationsDomain from "./recommendations";
export { getRecommendations, rankCandidates } from "./recommendations";
export type {
  Recommendation,
  RecommendationSet,
  RecDeps,
  RecKv,
  RankSignals,
  RankedRec,
} from "./recommendations";

export * as syncDomain from "./sync";
export { resolveSyncOp } from "./sync";
export type { SyncDecision, SyncOpResult, SyncPull } from "./sync";

export * as pushDomain from "./push";
export * as dailyMessage from "./daily-message";
export { planDelivery } from "./push";
export type { NotificationPrefs, DeliveryPlan, PushCategory } from "./push";
export * as membership from "./membership";
export { isActiveMember } from "./membership";
export * as ordersDomain from "./orders";
export * as leaderDomain from "./leader";
export * as orderEvents from "./order-events";
export { type RevenueCatEvent, handleRevenueCatEvent } from "./store-events";
export * as pollResult from "./poll-result";
export {
  computeIrv,
  computePlurality,
  computePollResult,
  firstPreferenceTallies,
} from "./poll-result";
export * as catalogHealthDomain from "./catalog-health";
export { CATALOG_CHECK_NAMES } from "./catalog-health";

export { cleanBookMarkup } from "./epub-clean";

export * from "./chapter-position";
export { extractChapters, bookFileText } from "./epub-chapters";
export type { ExtractedChapter, ExtractedChapters } from "./epub-chapters";
export type { ReadBookFile } from "./epub-package";
export * from "./chapters";
export * from "./chapter-text";
export * from "./reader-chapters";
export * from "./listings";
export * from "./read-gate";
export { bookFile, epubStream } from "./book-file";
export { refreshCatalogContents } from "./stored-contents";
export * as dictionaryDomain from "./dictionary";

export const releasesDomain = { ...releaseBooks, ...releaseChapters, ...releaseFiles };
export { isReleaseSlug, RELEASE_IMPORT_MAX_BYTES } from "./release-books";
export { chapterTitleCss } from "./chapter-title-style";
export type { PutReleaseChapter } from "./release-chapters";
export { CHAPTER_MAX_BYTES, DOCX_MAX_BYTES } from "./release-text";
