# API contract for the rebuild

What web and phone both build against. The shapes are in `src/reads.ts` (chapters, reads, seats), `src/talk.ts` (notes and talk) and `src/services.ts` (the rest); the design is the Foxing rebuild plan and its design check. Nothing here is built yet unless a row says "exists".

- Paths are under `/api/v1` unless they start with another root. An endpoint of the live API that is not listed here does not change.
- Hooks are in `packages/client`. "none" means no app calls it.
- Items are the numbers in the plan's build list. The first builds the endpoint; the rest use it.
- A page is 50 rows, with `?cursor=` for the next. Times are epoch milliseconds; money is integer cents.
- Failures are problem details, as today. Screens branch on `code` (`ReadErrorCode`) and show `detail`.
- "(Q3)" means the row follows the recommendation in question 3 at the end.

Who may call:

| Word    | Meaning                                                                   |
| ------- | ------------------------------------------------------------------------- |
| anyone  | signed in or not                                                          |
| reader  | any signed-in person with a profile                                       |
| seat    | a seat that is `active` or `past_due`, the leader and co-leaders included |
| leaders | the leader and co-leaders                                                 |
| leader  | the leader only                                                           |
| admin   | Foxing's administrators                                                   |

## Reads

| Method | Path                             | Request                       | Response                                                | Who                                                                          | Hook                                | Items              |
| ------ | -------------------------------- | ----------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------- | ------------------ |
| GET    | `/reads`                         | `ReadsQuery` (query)          | `ReadsPage`                                             | anyone; listed reads only                                                    | `useReads`                          | 5, 13, 15, 19, 20  |
| GET    | `/reads/mine`                    | none                          | `{ reads: MyReadCard[] }`                               | reader                                                                       | `useReadsIndex` (with `GET /reads`) | 5, 13, 19, 20      |
| GET    | `/reads/:idOrSlug`               | `?code=` for a link-only read | `ReadPage`                                              | anyone; `view: "seat"` for a seat, 404 for a link-only read without its code | `useReadPage`                       | 5, 7, 8, 9, 10, 11 |
| POST   | `/reads`                         | `CreateReadInput`             | `{ read: ReadInfo }`, a draft                           | reader                                                                       | `useCreateRead`                     | 5, 10, 11          |
| PATCH  | `/reads/:id`                     | `UpdateReadInput`             | `{ read: ReadInfo }`                                    | leader; co-leaders the about text (Q7)                                       | `useUpdateRead`                     | 5, 10, 11          |
| DELETE | `/reads/:id`                     | none                          | `{ ok: true }`                                          | leader; a draft only                                                         | `useDeleteRead`                     | 5, 10, 11          |
| POST   | `/reads/:id/publish`             | none                          | `{ read: ReadInfo }`                                    | leader                                                                       | `usePublishRead`                    | 5, 10, 11          |
| POST   | `/reads/:id/finish`              | none                          | `{ read: ReadInfo }`                                    | leader                                                                       | `useFinishRead`                     | 5, 10, 11, 14      |
| POST   | `/reads/:id/cancel`              | none                          | `{ read: ReadInfo; refunds: number }`                   | leader                                                                       | `useCancelRead`                     | 5, 10, 11, 14      |
| POST   | `/reads/:id/pause`               | `PauseReadInput`              | `{ chapters: ReadChapterItem[] }`                       | leaders                                                                      | `usePauseRead`                      | 5, 10, 11          |
| POST   | `/reads/:id/hand-over`           | `HandOverReadInput`           | `{ read: ReadInfo }`                                    | leader                                                                       | `useHandOverRead`                   | 5, 10, 11, 14      |
| POST   | `/reads/:id/next`                | `NextReadInput`               | `{ read: ReadInfo }`, a draft                           | leader                                                                       | `useStartNextRead`                  | 5, 10, 11          |
| POST   | `/reads/:id/invite-code`         | none                          | `{ joinCode: string }`                                  | leader (Q7)                                                                  | `useRotateInviteCode`               | 5, 10, 11          |
| PUT    | `/reads/:id/schedule`            | `SetScheduleInput`            | `{ chapters: ReadChapterItem[] }`                       | leaders                                                                      | `useSetSchedule`                    | 5, 10, 11          |
| PATCH  | `/reads/:id/chapters/:chapterId` | `UpdateReadChapterInput`      | `{ chapter: ReadChapterItem; intro: string \| null }`   | leaders                                                                      | `useUpdateReadChapter`              | 5, 10, 11          |
| GET    | `/reads/:id/live`                | WebSocket                     | `ReadLiveMessage` frames, `PING_FRAME` and `PONG_FRAME` | seat                                                                         | `useReadLive`                       | 8, 9, 10, 11       |

## Seats and join links

| Method | Path                               | Request                  | Response                                                                                                      | Who                                                               | Hook                  | Items           |
| ------ | ---------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------- | --------------- |
| POST   | `/reads/:id/join`                  | `JoinReadInput`          | `JoinResult`; 403 `adult_required` when the read is `adultsOnly` and the reader has not confirmed 18 or older | reader; also accepts an invitation                                | `useJoinRead`         | 5, 9, 13, 14    |
| GET    | `/join/:code`                      | none                     | `JoinPreview`                                                                                                 | anyone                                                            | `useInvitePreview`    | 5, 3, 13        |
| POST   | `/join/:code`                      | `JoinReadInput`          | `JoinResult`                                                                                                  | reader                                                            | `useJoinByCode`       | 5, 3, 13, 14    |
| PATCH  | `/reads/:id/seats/me`              | `Partial<JoinReadInput>` | `{ seat: MySeat }`                                                                                            | seat                                                              | `useUpdateSeat`       | 5, 9, 10        |
| DELETE | `/reads/:id/seats/me`              | none                     | `{ ok: true }`                                                                                                | reader with a seat, never the leader; also declines an invitation | `useLeaveRead`        | 5, 9, 14        |
| GET    | `/reads/:id/people`                | `?status=&cursor=`       | `ReadPeoplePage`                                                                                              | seat; `leading` and other states for leaders                      | `useReadPeople`       | 5, 8, 9, 10, 11 |
| POST   | `/reads/:id/seats/:userId/approve` | none                     | `{ person: ReadPerson }`                                                                                      | leaders                                                           | `useApproveSeat`      | 5, 10, 11, 14   |
| POST   | `/reads/:id/seats/:userId/decline` | none                     | `{ ok: true }`                                                                                                | leaders (Q8)                                                      | `useDeclineSeat`      | 5, 10, 11       |
| POST   | `/reads/:id/seats/:userId/ban`     | `BanSeatInput`           | `{ person: ReadPerson }`                                                                                      | leaders, on readers; leader, on co-leaders                        | `useBanSeat`          | 5, 10, 11, 14   |
| POST   | `/reads/:id/seats/:userId/unban`   | none                     | `{ person: ReadPerson }`, now `left`                                                                          | leaders                                                           | `useUnbanSeat`        | 5, 10, 11       |
| POST   | `/reads/:id/seats/:userId/mute`    | `MuteSeatInput`          | `{ person: ReadPerson }`                                                                                      | leaders, on readers; leader, on co-leaders                        | `useMuteSeat`         | 5, 10, 11       |
| POST   | `/reads/:id/seats/:userId/role`    | `SetSeatRoleInput`       | `{ person: ReadPerson }`                                                                                      | leader                                                            | `useSetSeatRole`      | 5, 10, 11       |
| GET    | `/reads/:id/emails`                | none                     | `ReadEmails`                                                                                                  | leader                                                            | `useReadEmails`       | 5, 10, 11       |
| POST   | `/reads/:id/emails/export`         | none                     | `text/csv`; writes an audit row                                                                               | leader                                                            | `useExportReadEmails` | 5, 10, 11       |

## Chapters and the reader

| Method | Path                                      | Request                                              | Response                             | Who                                                                                         | Hook                                                  | Items            |
| ------ | ----------------------------------------- | ---------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------- |
| GET    | `/books/:id/chapters`                     | none                                                 | `BookChapters`                       | anyone for a classic or listing; the owner for an upload; the owner and seats for a release | `useBookChapters`                                     | 4, 9, 10, 11, 16 |
| PUT    | `/books/:id/chapters`                     | `SetBookChaptersInput`                               | `BookChapters`                       | who typed the listing; the owner of a release                                               | `useSetBookChapters`                                  | 4, 10, 11, 16    |
| POST   | `/books/:id/chapters/:chapterId/merge`    | `MergeChapterInput`                                  | `BookChapters`                       | as above                                                                                    | `useMergeChapter`                                     | 4, 10, 11, 16    |
| PUT    | `/books/:id/chapters/:chapterId/finished` | `FinishChapterInput`                                 | `{ chapters: ReaderChapter[] }`      | reader who may open the chapter                                                             | `useFinishChapter`                                    | 4, 8, 9          |
| POST   | `/reads/:id/chapters/:chapterId/reveal`   | none                                                 | `{ chapter: ReadChapterItem }`       | seat; an open chapter only                                                                  | `useRevealChapter`                                    | 7, 8, 9          |
| GET    | `/listings`                               | `?q=`                                                | `{ listings: ListingItem[] }`        | reader (Q11)                                                                                | `useListings`                                         | 4, 10, 11        |
| POST   | `/listings`                               | `CreateListingInput`                                 | `BookChapters & { book: BookRef }`   | reader                                                                                      | `useCreateListing`                                    | 4, 10, 11        |
| POST   | `/listings/:id/copy`                      | none                                                 | `BookChapters & { book: BookRef }`   | reader                                                                                      | `useCopyListing`                                      | 4, 10, 11        |
| GET    | `/books/:id/reader`                       | none                                                 | `BookReaderPage`                     | who may open the book's file                                                                | `useReaderPage`                                       | 7, 9, 17, 18     |
| GET    | `/books/:id/file`                         | `If-None-Match`                                      | `application/epub+zip`, with an ETag | who may open the book's file; a release holds only the chapters open to this viewer         | none: `bookFilePath(bookId)`, downloaded by the phone | 7, 9             |
| PUT    | `/books/:id/progress`                     | `{ locator: Locator; progressPct: number }` (exists) | `SaveProgressResult`                 | reader who may open the book's file                                                         | `useSaveProgress`                                     | 4, 9             |

`GET /books/:id/file` takes the same sign-in as the rest of `/api/v1` (the phone sends the Better Auth cookie as a header, so the file downloader works) and answers 304 to `If-None-Match`. A release's file grows as chapters open, so the phone treats `BookChapter` `href`, `fragment`, `startProgression` and `fileVersion` as the truth and keeps `progressPct` for display only. It serves classics from the same cleaned files the website reads (plan section 4a), so it does not redirect.

## Chapter page, notes and talk

| Method      | Path                                   | Request                                                                                   | Response                                   | Who                                                     | Hook                               | Items        |
| ----------- | -------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------- | ---------------------------------- | ------------ |
| GET         | `/reads/:id/chapters/:chapterId`       | none                                                                                      | `ChapterPage`                              | seat                                                    | `useChapterPage`                   | 8, 9, 10, 11 |
| GET         | `/reads/:id/chapters/:chapterId/notes` | `?cursor=`                                                                                | `ReadNotesPage`                            | seat, once group talk is open to them                   | `useChapterNotes`                  | 8, 9         |
| GET         | `/books/:id/notes`                     | `?read=&chapter=&cursor=`                                                                 | `BookNotes`                                | anyone for `popular` on a classic; the rest by the gate | `useBookNotes`                     | 8, 9         |
| GET         | `/annotations`                         | `?types=&cursor=`                                                                         | `MyNotesPage`                              | reader                                                  | `useMyAnnotations`                 | 8, 9, 19, 20 |
| POST        | `/annotations`                         | `SaveNoteInput`                                                                           | `SaveNoteResult`                           | reader; a seat for `visibility: "read"`                 | `useSaveNote`                      | 4, 8, 9      |
| PATCH       | `/annotations/:id`                     | `UpdateNoteInput`                                                                         | `SaveNoteResult`                           | the note's writer                                       | `useUpdateAnnotation`              | 8, 9         |
| DELETE      | `/annotations/:id`                     | `RemoveInput`                                                                             | `{ ok: true }`                             | the note's writer; leaders for a shared one             | `useDeleteAnnotation`              | 8, 9, 10, 11 |
| PUT         | `/annotations/:id/pin`                 | `{ on: boolean }`                                                                         | `{ ok: true }`                             | leaders                                                 | `usePinNote`                       | 8, 10, 11    |
| GET         | `/reads/:id/threads`                   | `?cursor=`                                                                                | `ReadThreadsPage`                          | seat                                                    | `useReadThreads`                   | 8, 9         |
| POST        | `/reads/:id/threads`                   | `CreateReadThreadInput`                                                                   | `{ thread: ReadThreadItem }`               | seat; leaders for an announcement                       | `useCreateThread`                  | 8, 9, 10, 11 |
| GET         | `/threads/:id`                         | `?cursor=`                                                                                | `ReadThreadPage`                           | seat, by the gate                                       | `useThreadPage`                    | 8, 9         |
| DELETE      | `/threads/:id`                         | `RemoveInput`                                                                             | `{ ok: true }`                             | its writer; leaders; never a chapter's thread           | `useRemoveThread`                  | 8, 9, 10, 11 |
| PUT         | `/threads/:id/pin`                     | `{ on: boolean }`                                                                         | `{ ok: true }`                             | leaders                                                 | `usePinThread`                     | 8, 10, 11    |
| POST        | `/threads/:id/posts`                   | `CreatePostInput`                                                                         | `{ post: ReadPostItem }`                   | seat, by the gate                                       | `useCreatePost`                    | 8, 9         |
| DELETE      | `/posts/:id`                           | `RemoveInput`                                                                             | `{ ok: true }`                             | its writer; leaders                                     | `useRemovePost`                    | 8, 9, 10, 11 |
| PUT         | `/posts/:id/pin`                       | `{ on: boolean }`                                                                         | `{ ok: true }`                             | leaders                                                 | `usePinPost`                       | 8, 10, 11    |
| POST        | `/reads/:id/polls`                     | `CreatePollInput`                                                                         | `{ poll: ReadPoll }`                       | leaders                                                 | `useCreatePoll`                    | 8, 10, 11    |
| POST        | `/polls/:id/vote`                      | `{ ranks: string[] }` (exists)                                                            | `{ ok: true }`                             | seat                                                    | `useVotePoll`                      | 8, 9         |
| POST        | `/polls/:id/close`                     | none (exists)                                                                             | `{ result }`                               | leaders                                                 | `useClosePoll`                     | 8, 10, 11    |
| POST        | `/reads/:id/meetings`                  | `CreateMeetingInput`                                                                      | `{ meeting: ReadMeeting }`                 | leaders                                                 | `useCreateMeeting`                 | 8, 10, 11    |
| POST        | `/meetings/:id/cancel`                 | none (exists)                                                                             | `{ meeting: ReadMeeting }`                 | leaders                                                 | `useCancelMeeting`                 | 8, 10, 11    |
| POST        | `/meetings/:id/rsvp`                   | `{ status: RsvpStatus }` (exists)                                                         | `{ ok: true }`                             | seat                                                    | `useRsvp`                          | 8, 9         |
| PUT, DELETE | `/reactions`                           | `{ targetType, targetId, kind }` (exists)                                                 | `{ ok: true }`                             | reader who may see the target, by the gate              | `useReaction`, `useLikeAnnotation` | 8, 9         |
| POST        | `/sync`                                | `annotation` takes `SaveNoteInput`; new `reader_chapter` takes `SyncReaderChapterPayload` | each note's result gains `SyncNoteOutcome` | reader                                                  | none: the phone's `queueWrite`     | 4, 8, 9      |

Polls, one form: a `ReadPoll` is `single` (one choice, or `maxChoices` of them: pick several) or `irv` (ranked; the ballot is `ranks` in order and may stop short). An option is plain words, a book (`bookId`; the server sets `label` to the book's title and sends `book`) or a meeting date (`startsAt`). `closesAt` stops votes at that time and the server's sweep then closes the poll. `result` is null until the poll is closed, then says who won, whether the lead was shared, and each round. Who voted for what is never sent. In a book club a closed poll with one clear winning book starts that book as the club's next read by itself (`started`); on a tie the club's leaders start one of the tied books with `POST /clubs/:id/reads` and `fromPollId`.

Meetings: `POST /reads/:id/meetings` takes `MeetingFields` (place name, address, video link, `rsvpLimit`, `hostId`, the chapters it discusses as `discussesReadId`, `fromChapterId`, `toChapterId`) and `repeat` (`weekly`, `biweekly`, `monthly`: this meeting and the next three). A date already past records a meeting that happened: leaders only, nobody is told. `GET /reads/:id/meeting-reads` lists what a meeting can discuss. `PATCH /meetings/:id` changes one (`scope: "following"` also changes each later meeting of the repeat) and raises `revision`; a new time or place is told to everyone who has not said they are not coming, and so is `POST /meetings/:id/cancel` (same `scope`). The people leading, the host, and in a book club the member who set it may change it (`canChange`). `POST /meetings/:id/rsvp` takes `status` (`RsvpAnswer`) and `bringing`, and answers the status given: `going` to a full meeting is `waitlisted`, and the first person waiting takes a place that opens and is told. A `ReadMeeting` carries `going`, `maybe` and `waiting` by name, the oldest answer first. `POST /meetings/:id/attended` (`{ userId, attended }`) ticks who came; `attended` is sent only to people who may change the meeting. `POST /meetings/:id/thread` answers the meeting's own thread, making it on first use.

## Today, notifications and push

| Method | Path                     | Request                                               | Response                                                                                                   | Who                   | Hook                                                | Items     |
| ------ | ------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------- | --------------------------------------------------- | --------- |
| GET    | `/today`                 | none                                                  | `TodayPage`                                                                                                | reader                | `useToday`                                          | 12, 13    |
| GET    | `/notifications`         | `?cursor=` (exists)                                   | `NotificationsPage`; `data` is a `NotificationTarget`                                                      | reader                | `useNotifications`                                  | 12, 13    |
| PATCH  | `/me/notification-prefs` | `ReadNotificationPrefs`                               | `{ ok: true }`                                                                                             | reader                | `useSetNotificationPrefs`                           | 12, 13    |
| POST   | `/email/unsubscribe`     | `?token=`, signed; the mail app's one-click form post | `{ ok: true }`                                                                                             | anyone with the token | none: the web page behind the link calls it too     | 12        |
| POST   | `/push/register`         | `RegisterPushInput` (exists)                          | `{ ok: true }`; takes the token off any other account                                                      | reader                | `useRegisterPush`                                   | 12, 13    |
| DELETE | `/push/:token`           | none (exists)                                         | `{ ok: true }`                                                                                             | reader                | `useUnregisterPush`, before sign-out                | 12, 13    |
| PATCH  | `/me`                    | `{ timezone }` (exists)                               | `{ profile }`                                                                                              | reader                | `useUpdateMe`, at sign-in and when the zone changes | 12, 13    |
| POST   | `/me/adult`              | none                                                  | `{ adultConfirmedAt: number }`; 403 `adult_required` while the reader's app store says under 18            | reader                | `useConfirmAdult`                                   | 14, 5, 15 |
| POST   | `/me/age-signal`         | `AgeSignalInput`                                      | `{ ok: true }`; under 18 is kept and takes back an earlier confirm, 18 or over clears it, no age is stored | reader                | `useSendAgeSignal`, phone only                      | 13, 14    |

## Money

| Method | Path                    | Request                 | Response                                       | Who                                                                | Hook                                            | Items          |
| ------ | ----------------------- | ----------------------- | ---------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------- | -------------- |
| POST   | `/reads/:id/checkout`   | `SeatCheckoutInput`     | `CheckoutResult`                               | reader, 18 or over                                                 | `useSeatCheckout`                               | 14, 15         |
| GET    | `/orders`               | none                    | `{ orders: Order[] }`                          | reader, their own                                                  | `useOrders`                                     | 14, 15         |
| GET    | `/orders/:id`           | none                    | `{ order: Order }`                             | the buyer                                                          | `useOrder`, polled after Stripe sends them back | 14, 15         |
| POST   | `/orders/:id/cancel`    | none                    | `{ order: Order }`, ending at the period's end | the buyer, a monthly seat                                          | `useCancelOrder`                                | 14, 15         |
| POST   | `/orders/:id/refund`    | none                    | `{ order: Order }`                             | the buyer, by the refund rule; the leader, any order in their read | `useRefundOrder`                                | 14, 10, 11, 15 |
| POST   | `/billing/checkout`     | `{ plan }` (exists)     | `CheckoutResult`                               | reader                                                             | `useCheckout`                                   | 14, 15         |
| POST   | `/billing/portal`       | none (exists)           | `{ url: string }`                              | a web Plus subscriber                                              | `useBillingPortal`                              | 14, 15         |
| GET    | `/me/leader`            | none                    | `{ account: LeaderAccount }`                   | reader                                                             | `useLeaderAccount`                              | 14, 10, 11     |
| POST   | `/me/leader/onboarding` | none                    | `{ url: string }`, Stripe's form               | reader, 18 or over                                                 | `useLeaderOnboarding`                           | 14, 10, 11     |
| POST   | `/me/leader/dashboard`  | none                    | `{ url: string }`, Stripe's own page           | reader with an account                                             | `useLeaderDashboard`                            | 14, 10, 11     |
| GET    | `/me/leader/payouts`    | `?cursor=`              | `LeaderPayouts`                                | reader with an account                                             | `useLeaderPayouts`                              | 14, 10, 11     |
| GET    | `/reads/:id/earnings`   | `?cursor=`              | `ReadEarnings`                                 | leader                                                             | `useReadEarnings`                               | 14, 10, 11     |
| POST   | `/webhooks/stripe`      | Stripe's event (exists) | `{ received: true }`                           | Stripe, signed                                                     | none                                            | 14             |
| POST   | `/webhooks/revenuecat`  | RevenueCat's event      | `{ received: true }`                           | RevenueCat, by its secret (Q6)                                     | none                                            | 14, 15         |

## Uploads, releases and writers

| Method | Path                                   | Request                                                                    | Response                                                                        | Who                                          | Hook                                        | Items      |
| ------ | -------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------- | ---------- |
| POST   | `/uploads`                             | raw EPUB (exists)                                                          | 202 `UploadItem`, `preparing`                                                   | reader                                       | `useUploadBook`                             | 4, 7       |
| GET    | `/uploads`                             | none                                                                       | `{ uploads: UploadItem[] }`                                                     | reader, their own                            | `useUploads`, polled while one is preparing | 4, 7, 9    |
| PATCH  | `/uploads/:bookId`                     | `AiAllowedInput`                                                           | `{ upload: UploadItem }`                                                        | the uploader                                 | `useUpdateUpload`                           | 17, 18     |
| DELETE | `/uploads/:bookId`                     | none (exists)                                                              | `{ ok: true }`                                                                  | the uploader                                 | `useDeleteUpload`                           | 7          |
| GET    | `/releases`                            | none                                                                       | `{ releases: ReleaseCard[] }`                                                   | reader, their own                            | `useReleases`                               | 16, 10, 11 |
| POST   | `/releases`                            | `CreateReleaseInput`                                                       | `{ release: ReleasePage }`                                                      | reader                                       | `useCreateRelease`                          | 16         |
| GET    | `/releases/:id`                        | none                                                                       | `{ release: ReleasePage }`                                                      | the owner                                    | `useRelease`                                | 16, 10, 11 |
| PATCH  | `/releases/:id`                        | `UpdateReleaseInput`                                                       | `{ release: ReleasePage }`                                                      | the owner                                    | `useUpdateRelease`                          | 16, 17     |
| DELETE | `/releases/:id`                        | none                                                                       | `{ withdrawn: boolean }`: withdrawn if any published read used it, else deleted | the owner (Q1)                               | `useDeleteRelease`                          | 16         |
| POST   | `/releases/:id/import`                 | raw EPUB                                                                   | 202 `{ release: ReleasePage }`                                                  | the owner                                    | `useImportRelease`                          | 16         |
| POST   | `/releases/:id/chapters`               | `PutReleaseChapterInput`, or a raw DOCX with the other fields in the query | `{ chapter: BookChapter }`                                                      | the owner                                    | `usePutReleaseChapter`                      | 16         |
| GET    | `/releases/:id/chapters/:chapterId`    | none                                                                       | `ReleaseChapterText`                                                            | the owner; co-leaders of a read of it        | `useReleaseChapter`                         | 16, 10, 11 |
| GET    | `/releases/:id/epub`                   | none                                                                       | `application/epub+zip`, compiled from the ready chapters                        | the owner; seats, once every chapter is open | none: a download link                       | 16, 9      |
| POST   | `/api/carrel/v1/releases/:id/chapters` | as `/releases/:id/chapters`                                                | `{ chapter: BookChapter }`                                                      | Carrel's key, as the site owner              | none                                        | 16         |

## AI helper and dictionary

| Method | Path                | Request            | Response                                                    | Who                                                                                   | Hook            | Items          |
| ------ | ------------------- | ------------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------------------- | --------------- | -------------- |
| POST   | `/companion`        | `CompanionRequest` | event stream: `delta`, `error`, `done` with `CompanionDone` | Plus readers who may open the book, if it allows AI; leaders for `discussion_starter` | `useCompanion`  | 17, 18, 10, 11 |
| GET    | `/dictionary/:word` | `?language=`       | `{ entry: DictionaryEntry \| null }`                        | reader                                                                                | `useDictionary` | 17, 18         |

The dictionary is free for every signed-in reader and makes no outside call: Wiktionary's English entries, loaded into `dictionary_words` by `scripts/dictionary/load.ts`. Send the selected text as it is; the server trims punctuation and tries its spellings, and `entry.word` is the one it found. `entry.related` holds the entries to show under it, in order: the words an inflected or old spelling points to ("foxes": fox) and the selection's other spelling ("But" answers "but", with the surname related). Show `entry.credit` with its link, and link each related word to its own `url`, wherever a definition is shown (CC BY-SA 4.0). `language` defaults to `en`, the only one loaded.

`ChapterDigest` is the stored summary behind `story_so_far` and `character_map`. No endpoint returns it.

## Safety

| Method       | Path                           | Request                 | Response                                         | Who          | Hook                               | Items     |
| ------------ | ------------------------------ | ----------------------- | ------------------------------------------------ | ------------ | ---------------------------------- | --------- |
| POST         | `/reports`                     | `ReportInput`           | `{ ok: true }`                                   | reader       | `useReport`, with `REPORT_REASONS` | 6, 8, 13  |
| GET          | `/blocks`                      | none                    | `{ blocked: ProfileSummary[] }`                  | reader       | `useBlocks`                        | 6, 13     |
| POST, DELETE | `/blocks/:userId`              | none                    | `{ ok: true }`                                   | reader       | `useBlock`                         | 6, 8, 13  |
| GET          | `/reads/:id/reports`           | `?cursor=`              | `ReadReportsPage`                                | leaders (Q4) | `useReadReports`                   | 6, 10, 11 |
| POST         | `/reads/:id/reports/:reportId` | `CloseReadReportInput`  | `{ ok: true }`                                   | leaders (Q4) | `useCloseReadReport`               | 6, 10, 11 |
| GET          | `/admin/reports`               | `?page=`                | a page of `AdminReport`, in the admin list shape | admin        | none: a web loader                 | 6         |
| POST         | `/admin/reports/:id`           | `CloseAdminReportInput` | `{ ok: true }`                                   | admin        | none: a web action                 | 6         |
| POST         | `/admin/releases/:id/withdraw` | `RemoveInput`           | `{ ok: true }`                                   | admin        | none: a web action                 | 16        |

`useReport`, `useBlock`, `useBlocks`, `REPORT_REASONS`, `/reports`, `/blocks` and `/admin/reports` are built on the `safety` branch under those names; question 4 lists what they still need.

## Account

| Method | Path              | Request              | Response                                                                     | Who                                 | Hook               | Items     |
| ------ | ----------------- | -------------------- | ---------------------------------------------------------------------------- | ----------------------------------- | ------------------ | --------- |
| GET    | `/account/reads`  | none                 | `{ reads: AccountRead[] }`                                                   | reader                              | `useAccountReads`  | 5, 14     |
| DELETE | `/account`        | `DeleteAccountInput` | 204                                                                          | reader, signed in within 10 minutes | `useDeleteAccount` | 5, 14, 16 |
| GET    | `/account/export` | none (exists)        | gains `uploads`, `releases`, `orders`, `readerChapters`, `reports`, `blocks` | reader, signed in within 10 minutes | none: a download   | 5, 14, 16 |

## Web addresses the phone depends on

Served by the website, outside `/api/v1`: `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` for `/join/*`, `/reads/*` and `/read/*`; `/join/:code`; `/reads/:slug`; `/reads/:slug/chapters/:chapterId`; `/reads/:slug/t/:threadId`; `/read/:slug?read=<id>&chapter=<id>`. `/clubs/*` redirects to `/reads/*`.

## Renames

The old names stay until the item that replaces them lands, so both apps compile meanwhile. Shapes that change get a new name for the same reason.

### Hooks

| Today                                      | Becomes                   | Phone files that use it                                                                                                                                                                           |
| ------------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useClubsIndex`                            | `useReadsIndex`           | `app/(tabs)/clubs.tsx`, `app/scan.tsx`                                                                                                                                                            |
| `useClubPage`                              | `useReadPage`             | `app/clubs/[id].tsx`, `components/reader/club-panel-sheet.tsx`                                                                                                                                    |
| `useClubLive`                              | `useReadLive`             | `app/clubs/thread/[threadId].tsx`, `app/reader/[id].tsx`, `components/reader/club-panel-sheet.tsx`                                                                                                |
| `useCreateClub`                            | `useCreateRead`           | `components/clubs/create-club-sheet.tsx`                                                                                                                                                          |
| `useUpdateClub`                            | `useUpdateRead`           | `components/clubs/club-reading-tab.tsx`                                                                                                                                                           |
| `useJoinClub`                              | `useJoinRead`             | `app/clubs/[id].tsx`                                                                                                                                                                              |
| `useLeaveClub`                             | `useLeaveRead`            | `app/clubs/[id].tsx`                                                                                                                                                                              |
| `useApproveMember`                         | `useApproveSeat`          | `components/clubs/club-detail-tabs.tsx`                                                                                                                                                           |
| `useAccountClubs`                          | `useAccountReads`         | `components/settings/account-sheets.tsx`                                                                                                                                                          |
| `useBookAnnotations`                       | `useBookNotes`            | `app/book/[id].tsx`, `app/reader/[id].tsx`, `components/reader/{club-panel-sheet,highlights-sheet,passage-comment-sheet}.tsx`, `components/reader/use-reader-layer-sync.ts`, `lib/reader-data.ts` |
| `useCreateAnnotation`, `usePassageComment` | `useSaveNote`             | `components/reader/passage-comment-sheet.tsx`                                                                                                                                                     |
| `useAddSchedule`, `useRemoveSchedule`      | deleted; `useSetSchedule` | `components/clubs/meeting-poll-modals.tsx`, `components/clubs/club-reading-tab.tsx`                                                                                                               |

These keep their names but change what they take or return: `useThreadPage`, `useCreateThread` (no `chapter` or `bookId`), `useRemovePost`, `useCreatePoll`, `useCreateMeeting`, `useInvitePreview`, `useJoinByCode`, `useMyAnnotations` (now pages), `useUpdateAnnotation`, `useReaderPage`, `useSaveProgress`, `useUploadBook`, `useCheckout`, `useSetNotificationPrefs`, `useCompanion`, `useDeleteAccount` (null now cancels the read). Hooks that took `clubId` take `readId`.

Cache keys: `clubs`, `clubsIndex`, `clubPages`, `clubPage` and `accountClubs` become `reads`, `readsIndex`, `readPages`, `readPage` and `accountReads`.

### Types

| Today                                                                                | Becomes                                            |
| ------------------------------------------------------------------------------------ | -------------------------------------------------- |
| `ClubCard`, `ClubInfo`, `ClubPage`, `ClubsIndex`                                     | `ReadCard`, `ReadInfo`, `ReadPage`, `ReadsIndex`   |
| `ClubMembership`, `ClubMemberStatus`, `ClubRole`                                     | `MySeat`, `SeatStatus`, `SeatRole`                 |
| `ClubMemberItem`                                                                     | `ReadPerson`                                       |
| `ClubThreadItem`, `ThreadPage`, `ClubPostItem`                                       | `ReadThreadItem`, `ReadThreadPage`, `ReadPostItem` |
| `ClubPollItem`, `ClubMeetingItem`                                                    | `ReadPoll`, `ReadMeeting`, same shape              |
| `ClubScheduleItem`                                                                   | deleted; `ReadChapterItem`                         |
| `ClubLiveMessage`                                                                    | `ReadLiveMessage`                                  |
| `InvitePreview`                                                                      | `JoinPreview`                                      |
| `ClubHandover`                                                                       | `AccountRead`                                      |
| `ReaderPage`                                                                         | `BookReaderPage`                                   |
| `ReaderAnnotations`                                                                  | `BookNotes`                                        |
| `ReaderMine`, `ResolvedOther`, `ResolvedComment`, `MyAnnotation`, `AnnotationAuthor` | `ReadNote`                                         |
| `Gate`, `OtherLayer`                                                                 | deleted; `GateAnswers`                             |
| `NewAnnotation` (client)                                                             | `SaveNoteInput`                                    |
| `CompanionAction`, `CompanionRequest` (client)                                       | move to `packages/types`, same names               |

### Fields

| Where                                               | Change                                                                                                                                                                                                                 |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| read                                                | `name` is `title`, `description` is `about`, `creatorId` is `leader`, `currentBook` is `book`, `memberCount` is `seatsTaken`; `clubType`, `readingPace`, `chaptersPerWeek`, `genreTags` go                             |
| annotations, threads, sync payload, companion input | `chapter` (text) goes. Notes and threads carry `chapterId`; titles come from `BookChapter`                                                                                                                             |
| annotations                                         | `clubId` is `readId`; `selectedText` is `quote`; visibility is `private`, `read` or `public`: `club` and `friends` go                                                                                                  |
| thread                                              | `isAiStarter` and `bookId` go                                                                                                                                                                                          |
| meeting input                                       | `isRecurring`, `recurrenceRule`, `rsvpLimit` go                                                                                                                                                                        |
| reader page                                         | `book.epubUrl` goes: the phone uses `/books/:id/file`, the web builds its address from the slug. `shareableClubs` is `reads`                                                                                           |
| reader's layers                                     | `viewerProgressPct` and `gate` go                                                                                                                                                                                      |
| live messages                                       | `post` and `thread` carry ids; `poll_id` is `pollId`; `notice` goes                                                                                                                                                    |
| `BookPage`, `DiscoverPage`, `SearchSuggest`         | `clubs` is `reads`                                                                                                                                                                                                     |
| `ProfilePage`                                       | gains `leads: ReadCard[]`                                                                                                                                                                                              |
| `MyProfile`                                         | gains `ReadProfileFields`; `visibility.defaultAnnotation` is `private` or `public`                                                                                                                                     |
| notification categories                             | `streak` goes, `reads` is new; types `streak_at_risk` and `goal_met` go, `ReadNotificationType` is new                                                                                                                 |
| activity                                            | joining a read writes no `joined_club` row                                                                                                                                                                             |
| companion                                           | `word_aspect`, `language_difficulty`, `deep_dive`, `semantic_search`, `word_wise`, `chapter_feature`, `recommendations`, `reading_personality`, `book_insight` go; `story_so_far` is new. `GET /recommendations` stays |
| `ReportTarget`                                      | `read`, `book_review` and `reader_list` are live                                                                                                                                                                       |

### Routes

| Today                                                                | Becomes                                                       |
| -------------------------------------------------------------------- | ------------------------------------------------------------- |
| `/clubs`, `/clubs/mine`, `/clubs/:id` and everything under it        | `/reads`, `/reads/mine`, `/reads/:id`                         |
| `/clubs/:id/members/me`, `/clubs/:id/members/:userId/*`              | `/reads/:id/seats/me`, `/reads/:id/seats/:userId/*`           |
| `POST /clubs/:id/schedule`, `DELETE /clubs/:id/schedule/:scheduleId` | deleted; `PUT /reads/:id/schedule`                            |
| `GET /books/:id/annotations`, with `layers` and `progressGate`       | `GET /books/:id/notes`                                        |
| `POST /annotations/comments`                                         | deleted; `POST /annotations` with `type: "comment"`           |
| `/account/clubs`                                                     | `/account/reads`                                              |
| `/admin/clubs`, `/admin/clubs/:id`, `/admin/clubs/:id/verify`        | `/admin/reads`, `/admin/reads/:id`, `/admin/reads/:id/verify` |
| `GET /admin/stats`                                                   | gains `weeklyActiveReaders`                                   |

### Tables

`club_books` and `club_schedule` are dropped in item 21, with `clubs.reading_pace`, `chapters_per_week`, `club_type`, `bookstore`, `genre_tags`, `club_threads.chapter`, `annotations.chapter` and `books.rendered_texts`. `clubs` and `club_members` keep their names.

## Questions for the lead

Each names the clash or gap, then the recommendation the contract follows.

1. **Two meanings of a withdrawn release.** Finding 1: an admin's withdrawal stops all file access at once. Finding 3: a withdrawn release keeps its files while active seats need them. There is one column, `books.withdrawn_at`. Recommended: a second column, `withdrawn_by_admin`; only that one closes the book to seats.
2. **"Refused on every path" against "never dropped".** Finding 19 refuses a public note on anything but a classic, sync included, and finding 21 refuses filtered text. Finding 26 says a queued note is never dropped. Recommended: online the server refuses; from sync it is saved as private and `keptPrivate` says why.
3. **Private notes in an unopened chapter.** The gate table says writing is refused there, but a classic's text is open to read ahead. Recommended: the refusal covers shared notes and posts; a private note is allowed wherever the reader may open the text.
4. **Who gets a report.** The plan sends reports to the leader and an admin queue; finding 21 only says reports about leaders go to the admin alone. Recommended: leaders see reports on their read's posts, notes and threads, without the reporter's name; the admin sees all, and either one closes it. The `safety` branch still needs: the `read` target, a stored copy of the text, one open report per person and target, blocks that hide both ways, and a choice of status names (it has `open`, `actioned`, `dismissed`; keep those).
5. **Values nobody listed.** `clubs.pace` and `price_kind` have no values. Recommended: pace is `{ chaptersPerOpening, weekdays }` as JSON; price kind is `once` or `monthly`.
6. **Plus bought in the app.** Finding 10 says only the Stripe webhook writes `subscription_tier`, and `orders` has only Stripe ids. The plan now uses RevenueCat. Recommended: its webhook writes the tier through the same function, and `orders` gains `provider` and `provider_ref`.
7. **Co-leader powers left out of finding 18.** Title, cover, visibility, approval, time zone, join code, reports. Recommended: co-leaders see and share the join code and handle reports; the rest is the leader's.
8. **Seat moves missing from the table.** Declining a request, and paying again after `left`, `ended` or `invited`. Recommended: declining sets `left`; paying again works as it does from none.
9. **When "the next read" invites people.** It starts as a draft, so an invitation would open an unpublished read. Recommended: seats are made at once and people are told, and can see it, when it is published.
10. **A canceled read.** Nothing says what its seats keep. Recommended: refunded seats end; free seats keep what had opened, read only.
11. **Finding someone else's listing.** Another leader may use a listing, but listings never appear in search. Recommended: `GET /listings?q=`, used only by "Start a read".
12. **The spoiler tick.** The gate replaces the percent check, and nothing is said about the writer's own "contains spoilers" mark on notes, posts and threads. Recommended: keep it, as a cover the reader taps, since talk in one chapter can still give away a later one.
13. **`clubs.is_verified`.** In neither the kept nor the dropped list. Recommended: keep it for reads Foxing vouches for.
14. **Classes.** The plan's money section needs a class roster and an invoice for schools; no finding or build item has them, so the contract has nothing for them. Recommended: LEAD writes the design before item 2, since it adds columns.
15. **Foxing's own paid reads.** Publishing at a price needs a leader with payouts enabled, but the money for a house read stays with Foxing. Recommended: a leader who is an admin needs no Connect account, and no transfer is made.
16. **Reading a listing from your own upload.** Such notes sit in the uploaded book, not the read's, so they cannot be shared by position. Recommended: they stay private, and shared ones are typed on the chapter page, as finding 20 has it.
17. **Print.** "The same file goes to print" has no steps. Recommended: the admin downloads `GET /releases/:id/epub` and orders by hand; no endpoint.
18. **Old threads that match the same chapter.** The backfill can match several, but a chapter has one thread. Recommended: the oldest becomes the chapter's thread and the others' posts move into it.
19. **Unsubscribing from email.** One preference per category would turn push off as well. Recommended: the separate `emailCategories` map.
20. **Handing over a live read.** Nothing says whether the new leader must agree. Recommended: no, as today, with the `club_ownership` notification; a paid read already needs a co-leader with payouts.
