// A book club's form, for the web and the phone: its fields as they are typed, and what the API takes from them. Each app only gathers
// the fields (the web from a FormData, the phone from its state).
import {
  type BookClubCard,
  type BookClubMemberPage,
  CLUB_MEMBER_CAN,
  type ClubMemberCan,
  type CreateBookClubInput,
  type GenreSlug,
  type UpdateBookClubInput,
} from "@foxing/types";
import { dollars, priceFrom, questionsFrom, whole, within } from "./read-form";

export type ClubLeading = NonNullable<BookClubMemberPage["leading"]>;

export interface ClubDraft {
  name: string;
  about: string;
  visibility: "public" | "private";
  memberApproval: boolean;
  adultsOnly: boolean;
  /** Up to three genre slugs. */
  genres: GenreSlug[];
  priceKind: "free" | "once" | "monthly" | "yearly";
  priceDollars: string;
  goalBooks: string;
  rules: string;
  /** One question on each line. */
  joinQuestions: string;
  welcome: string;
  memberCan: ClubMemberCan[];
}

export const CLUB_DUES: { value: ClubDraft["priceKind"]; label: string }[] = [
  { value: "free", label: "Free" },
  { value: "yearly", label: "Each year" },
  { value: "monthly", label: "Each month" },
  { value: "once", label: "Once, on joining" },
];

export const MEMBERS_MAY: { can: ClubMemberCan; label: string }[] = [
  { can: "post", label: "Start a discussion" },
  { can: "poll", label: "Start a poll" },
  { can: "schedule", label: "Schedule a meeting" },
];

export const CLUB_HELP = {
  about: "Who it is for and what you like to read.",
  genres: "Up to three. People find the club by them.",
  goalBooks: "Leave it empty for no goal.",
  rules: "Shown before joining. People tick that they agree.",
  joinQuestions: "One on each line, up to five. Only the club's leaders see the answers.",
  welcome: "Shown once to each new member.",
};

/** Over the form for the club's own shop and site. */
export const CLUB_LINKS = {
  verified: "Your shop's link comes first wherever the club's page says where to get the book.",
  unverified:
    "For a bookshop, a library, or a charity. The club's page shows these once Foxing has checked who runs the club: write to hello@foxing.app.",
};

export function clubDraft(club?: BookClubCard, leading?: ClubLeading): ClubDraft {
  // A class's price is its group's, and is not a club's dues.
  const price = club?.price && club.price.kind !== "group" ? club.price : null;
  return {
    name: club?.name ?? "",
    about: club?.about ?? "",
    visibility: club?.visibility ?? "public",
    memberApproval: club?.memberApproval ?? false,
    adultsOnly: club?.adultsOnly ?? false,
    genres: club?.genres ?? [],
    priceKind:
      price?.kind === "monthly" || price?.kind === "yearly" ? price.kind : price ? "once" : "free",
    priceDollars: price ? dollars(price.cents) : "",
    goalBooks: club?.goalBooks ? String(club.goalBooks) : "",
    rules: leading?.rules ?? "",
    joinQuestions: (leading?.joinQuestions ?? []).join("\n"),
    welcome: leading?.welcome ?? "",
    memberCan: club?.memberCan ?? [...CLUB_MEMBER_CAN],
  };
}

/** What a change to the club sends, or why it may not be sent. An emptied box is null, which clears it. */
export function clubInputFrom(d: ClubDraft): (UpdateBookClubInput & { name: string }) | string {
  if (!d.name.trim()) return "Give the club a name.";
  if (d.genres.length > 3) return "Choose three genres at most.";
  const price = d.priceKind === "free" ? null : priceFrom(d.priceKind, d.priceDollars);
  if (typeof price === "string") return price;
  if (d.goalBooks.trim() && !within(whole(d.goalBooks), 1, 366))
    return "Books to finish is a number from 1 to 366, or empty for no goal.";
  const joinQuestions = questionsFrom(d.joinQuestions);
  if (typeof joinQuestions === "string") return joinQuestions;
  return {
    name: d.name.trim(),
    about: d.about.trim() || null,
    visibility: d.visibility,
    memberApproval: d.memberApproval,
    adultsOnly: d.adultsOnly,
    genres: d.genres,
    price,
    goalBooks: whole(d.goalBooks) || null,
    rules: d.rules.trim() || null,
    joinQuestions,
    welcome: d.welcome.trim() || null,
    memberCan: d.memberCan,
  };
}

/** Making a club leaves an empty box out; only a change clears one. */
export function newClubFrom(d: ClubDraft): CreateBookClubInput | string {
  const input = clubInputFrom(d);
  if (typeof input === "string") return input;
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== null),
  ) as unknown as CreateBookClubInput;
}

/** Only what was changed: an old form left open does not write back what someone else has since changed, and a co-leader may send the about text alone. */
export function clubChanges(d: ClubDraft, was: ClubDraft): UpdateBookClubInput | string {
  const [now, before] = [clubInputFrom(d), clubInputFrom(was)];
  if (typeof now === "string" || typeof before === "string")
    return now as UpdateBookClubInput | string;
  return Object.fromEntries(
    Object.entries(now).filter(
      ([key, value]) =>
        JSON.stringify(value) !== JSON.stringify(before[key as keyof UpdateBookClubInput]),
    ),
  );
}
