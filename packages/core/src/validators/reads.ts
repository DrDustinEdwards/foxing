// What the reads and seats routes accept (the shapes are in @foxing/types, src/reads.ts).
import { z } from "zod";
import { CLUB_MEMBER_CAN } from "@foxing/types";
import { clubVisibility, groupBell } from "../enums";
import { GENRE_SLUGS } from "../repositories/catalog/facets";
import { webUrl } from "./web-url";

/** A note, intro or post holds 5,000 characters. */
export const READ_TEXT_MAX = 5000;
export const READ_CHAPTER_LIMIT = 400;
export const READ_SEAT_LIMIT = 2000;
/** How many questions a leader may ask of a person who joins. */
export const READ_QUESTION_LIMIT = 5;

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const timezone = z
  .string()
  .max(64)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "unknown time zone");
const pace = z.object({
  chaptersPerOpening: z.number().int().min(1).max(50),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
});
const price = z.object({
  cents: z.number().int().min(100).max(1_000_000),
  currency: z.string().length(3).toLowerCase(),
  kind: z.enum(["once", "monthly"]),
});

const readFields = {
  title: z.string().trim().min(1).max(120),
  about: z.string().max(READ_TEXT_MAX),
  coverUrl: webUrl(),
  bookId: z.string().min(1),
  visibility: clubVisibility,
  memberApproval: z.boolean(),
  seatLimit: z.number().int().positive().max(READ_SEAT_LIMIT),
  timezone,
  startsOn: ymd,
  openTime: hhmm,
  pace,
  selfPaced: z.boolean(),
  adultsOnly: z.boolean(),
  price,
  joinQuestions: z.array(z.string().trim().min(1).max(200)).max(READ_QUESTION_LIMIT),
  rules: z.string().trim().min(1).max(READ_TEXT_MAX),
  welcome: z.string().trim().min(1).max(READ_TEXT_MAX),
};

export const createReadInput = z
  .object(readFields)
  .partial()
  .required({ title: true, timezone: true });

export const updateReadInput = z
  .object({
    ...readFields,
    about: readFields.about.nullable(),
    coverUrl: readFields.coverUrl.nullable(),
    seatLimit: readFields.seatLimit.nullable(),
    startsOn: ymd.nullable(),
    pace: pace.nullable(),
    price: price.nullable(),
    rules: readFields.rules.nullable(),
    welcome: readFields.welcome.nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "no fields to update" });
export type UpdateReadInput = z.infer<typeof updateReadInput>;

/** How many questions a leader may ask of a person who joins. */
export const JOIN_QUESTION_LIMIT = 5;

/** A book club's own fields; the rest of a read's are its reads'. */
const clubFields = {
  /** A club's dues: once, or each month or year. */
  price: price.extend({ kind: z.enum(["once", "monthly", "yearly"]) }),
  name: readFields.title,
  about: readFields.about,
  coverUrl: readFields.coverUrl,
  visibility: readFields.visibility,
  memberApproval: readFields.memberApproval,
  goalBooks: z.number().int().min(1).max(366),
  adultsOnly: readFields.adultsOnly,
  memberCan: z.array(z.enum(CLUB_MEMBER_CAN)).max(CLUB_MEMBER_CAN.length),
  rules: z.string().trim().min(1).max(5000),
  welcome: z.string().trim().min(1).max(5000),
  joinQuestions: z.array(z.string().trim().min(1).max(200)).max(JOIN_QUESTION_LIMIT),
  genres: z.array(z.enum(GENRE_SLUGS)).max(3),
};
/** POST /meetings/:id/host: left out, the person asking takes the turn. */
export const setHostInput = z.object({ userId: z.string().min(1).optional() });
export const readTogetherInput = z.object({ timezone });
/** GET /clubs and GET /reads: the words and the genre a list is narrowed by. */
export const findQuery = {
  q: z.string().trim().max(120).optional(),
  genre: z.enum(GENRE_SLUGS).optional(),
};
export const addWantedInput = z.object({
  bookId: z.string().min(1),
  pitch: z.string().trim().max(500).optional(),
});
export const createBookClubInput = z.object(clubFields).partial().required({ name: true });
export const updateBookClubInput = z
  .object({
    ...clubFields,
    price: clubFields.price.nullable(),
    about: clubFields.about.nullable(),
    coverUrl: clubFields.coverUrl.nullable(),
    goalBooks: clubFields.goalBooks.nullable(),
    rules: clubFields.rules.nullable(),
    welcome: clubFields.welcome.nullable(),
    // The club's own shop and site. Its page shows them once Foxing has verified the club.
    shopUrl: webUrl(300).nullable(),
    websiteUrl: webUrl(300).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "no fields to update" });
export type UpdateBookClubInput = z.infer<typeof updateBookClubInput>;
/** "Pick our next book": any of a read's fields, and the book. The club decides who may see it. */
/** A club's read takes its seats and its mark for adults from the club, so naming either here is refused, not ignored. */
export const startClubReadInput = z
  .strictObject(readFields)
  .omit({ visibility: true, seatLimit: true, adultsOnly: true })
  .partial()
  .required({ bookId: true })
  .extend({ fromPollId: z.string().min(1).optional() });

const chapterIds = z.array(z.string().min(1)).max(READ_CHAPTER_LIMIT);
export const setScheduleInput = z.union([
  z.object({ chapterIds }),
  z.object({
    chapters: z
      .array(z.object({ chapterId: z.string().min(1), opensAt: z.number().int().nullable() }))
      .max(READ_CHAPTER_LIMIT),
  }),
]);
export type SetScheduleInput = z.infer<typeof setScheduleInput>;

export const updateReadChapterInput = z
  .object({
    intro: z.string().max(READ_TEXT_MAX).nullable(),
    opensAt: z.number().int().nullable(),
  })
  .partial();

export const pauseReadInput = z.object({ days: z.number().int().min(1).max(365) });
export const handOverReadInput = z.object({ userId: z.string().min(1) });
export const nextReadInput = z.object({
  title: readFields.title,
  bookId: z.string().min(1).optional(),
});

export const joinReadInput = z
  .object({
    ownCopy: z.boolean(),
    shareEmail: z.boolean(),
    answers: z.array(z.string().trim().max(1000)).max(JOIN_QUESTION_LIMIT),
    agreeRules: z.boolean(),
    notify: groupBell,
  })
  .partial();
export type JoinReadInput = z.infer<typeof joinReadInput>;

export const inviteInput = z.object({
  usernames: z.array(z.string().trim().min(1).max(60)).min(1).max(50),
});

export const setSeatRoleInput = z.object({ role: z.enum(["moderator", "member"]) });
