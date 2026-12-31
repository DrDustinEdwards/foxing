// What a leader's screens decide, once for the website and the phone: which chapters are in the read and when each opens, what
// a leader may do to each person, and the book a leader types in. Each screen draws it its own way and asks its own "are you sure".
import type {
  BookRef,
  ReadInfo,
  ReadPerson,
  ReadSeatPage,
  SeatStatus,
  ReadReport,
  RefundsDue,
} from "@foxing/types";
import { useState } from "react";
import { MONEY_OPEN } from "./not-open";
import { REFUND_FEE } from "./read-form";
import { money, personName } from "./read-words";
import { REPORTED, reportReason } from "./social";
import { useBookChapters, useCreateListing } from "./chapters";
import { useSetSeesMoney } from "./club-money";
import { useLeaderPayouts } from "./orders";
import {
  useApproveSeat,
  useAskRefunds,
  useBanSeat,
  useDeclineSeat,
  useHandOverRead,
  useMuteSeat,
  useReadPeople,
  useSetSchedule,
  useSetSeatRole,
  useUnbanSeat,
} from "./reads";

/** The read's page as its leader or a co-leader gets it. */
export type LeaderPage = ReadSeatPage & { leading: NonNullable<ReadSeatPage["leading"]> };

/** What the leader changed and has not saved, for one chapter: in or out of the read, and the date field's text. */
type Edit = { on?: boolean; at?: string };

/**
 * The schedule as the leader is editing it. `toText` and `fromText` turn a moment into the date field's text and back, on the
 * screen's own clock; `fromText` answers null for an empty field and NaN for text that is not a date.
 */
export function useScheduleDraft({
  page,
  bookId,
  now,
  intros = {},
  toText,
  fromText,
  dateProblem,
}: {
  page: LeaderPage;
  bookId: string;
  now: number;
  /** The intros already saved, by chapter, where the screen has them. */
  intros?: Record<string, string>;
  toText: (at: number | null) => string;
  fromText: (text: string) => number | null;
  dateProblem: string;
}) {
  const { read, chapters, leading } = page;
  const book = useBookChapters(bookId);
  const schedule = useSetSchedule();
  const [edits, setEdits] = useState(new Map<string, Edit>());
  const [openIntros, setOpenIntros] = useState(new Set<string>());
  const [savedIntros, setSavedIntros] = useState(intros);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // After a save the edits stay on screen until the read's own list arrives, then give way to it.
  const [savedOver, setSavedOver] = useState<typeof chapters | null>(null);
  if (savedOver && savedOver !== chapters) {
    setSavedOver(null);
    setEdits(new Map());
  }

  const inRead = new Map(chapters.map((c) => [c.chapterId, c]));
  const facts = new Map(leading.chapters.map((c) => [c.chapterId, c]));
  const over = !!(read.finishedAt ?? read.cancelledAt); // codespell:ignore
  // Until the book's list arrives there are only the read's own chapters to show.
  const rows = (
    book.data?.chapters ?? chapters.map((c) => ({ id: c.chapterId, title: c.title, isBody: true }))
  ).map((c) => {
    const was = inRead.get(c.id);
    const edit = edits.get(c.id);
    // The server's rule: once published, a chapter whose date has passed has opened, ready or not.
    const opened =
      !!was && !!read.publishedAt && (read.selfPaced || (was.opensAt ?? Infinity) <= now);
    return {
      id: c.id,
      title: c.title,
      was,
      opened,
      fact: facts.get(c.id),
      introOpen: openIntros.has(c.id),
      // A read with no chapters yet starts with the book's body chapters ticked.
      on: edit?.on ?? (chapters.length === 0 ? c.isBody : !!was),
      at: edit?.at ?? toText(was?.opensAt ?? null),
    };
  });
  const picked = rows.filter((r) => r.on);

  async function save(byPace: boolean): Promise<boolean> {
    setProblem(null);
    setSaved(false);
    const dated = picked.map((r) => ({ chapterId: r.id, opensAt: fromText(r.at) }));
    if (!byPace && dated.some((c) => Number.isNaN(c.opensAt))) {
      setProblem(dateProblem);
      return false;
    }
    const input = byPace ? { chapterIds: picked.map((r) => r.id) } : { chapters: dated };
    if (!(await schedule.run({ readId: read.id, ...input }))) return false;
    setSavedOver(chapters);
    setSaved(true);
    const kept = new Set(picked.map((r) => r.id));
    setSavedIntros(Object.fromEntries(Object.entries(savedIntros).filter(([id]) => kept.has(id))));
    return true;
  }

  return {
    book,
    rows,
    over,
    saved,
    savedIntros,
    saving: schedule.pending,
    busy: schedule.pending || !book.data,
    undated: read.selfPaced ? 0 : picked.filter((r) => !r.at.trim()).length,
    problem: problem ?? schedule.error,
    save,
    change(id: string, edit: Edit) {
      setSaved(false);
      setEdits(new Map(edits).set(id, { ...edits.get(id), ...edit }));
    },
    toggleIntro(id: string) {
      const next = new Set(openIntros);
      if (!next.delete(id)) next.add(id);
      setOpenIntros(next);
    },
    introSaved: (id: string, intro: string) => setSavedIntros({ ...savedIntros, [id]: intro }),
  };
}

export const SEAT_LISTS: { value: SeatStatus; label: string }[] = [
  { value: "active", label: "With a seat" },
  { value: "requested", label: "Asking to join" },
  { value: "waitlisted", label: "On the waiting list" },
  { value: "invited", label: "Invited" },
  { value: "pending_payment", label: "Yet to pay" },
  { value: "past_due", label: "Payment problem" },
  { value: "banned", label: "Removed" },
];

export const SEAT_ROLE = { owner: "Leader", moderator: "Co-leader", member: "" };

/**
 * The read's people, one list at a time, and what the viewer may do to each. Removing and handing over are asked first: `ask` opens
 * the screen's own question, with whatever the pressed button gave (`at`), and the screen then runs `ban` or `handOver`.
 */
export function useLeadPeople<At = void>({
  page,
  isLeader,
  viewerId,
  now,
  ask,
  club = false,
}: {
  /** A read's page, or as much of a book club's: its id and how many are waiting. */
  page: { read: { id: string }; leading: { waiting: number } };
  /** The people are a book club's members: the words say club and member. */
  club?: boolean;
  isLeader: boolean;
  viewerId: string | null;
  now: number;
  /** `due` is what removing them gives back; null when that is not known. */
  ask: (act: "remove" | "handOver", person: ReadPerson, at: At, due: RefundsDue | null) => void;
}) {
  const readId = page.read.id;
  const [status, setStatus] = useState<SeatStatus>(
    page.leading.waiting > 0 ? "requested" : "active",
  );
  const list = useReadPeople(readId, status);

  const approve = useApproveSeat();
  const decline = useDeclineSeat();
  const ban = useBanSeat();
  const unban = useUnbanSeat();
  const mute = useMuteSeat();
  const role = useSetSeatRole();
  const handOver = useHandOverRead();
  const seesMoney = useSetSeesMoney(readId);
  const refunds = useAskRefunds();
  const writes = [approve, decline, ban, unban, mute, role, handOver, seesMoney];
  /** One act at a time: an earlier act's error does not stay beside a later one that worked. */
  const fresh = (act: (at: At) => void) => (at: At) => {
    for (const w of writes) w.reset();
    act(at);
  };

  function actions(p: ReadPerson): { label: string; run: (at: At) => void }[] {
    const seat = { readId, userId: p.userId };
    const state = p.leading?.status;
    if (state === "requested" || state === "waitlisted") {
      return [
        {
          label: state === "waitlisted" ? "Give a seat" : "Let in",
          run: fresh(() => approve.fire(seat)),
        },
        { label: "Decline", run: fresh(() => decline.fire(seat)) },
      ];
    }
    if (state === "banned") return [{ label: "Lift the ban", run: fresh(() => unban.fire(seat)) }];
    // Nobody acts on the leader or on themselves, and a co-leader not on another co-leader.
    if (p.role === "owner" || p.userId === viewerId) return [];
    if (p.role === "moderator" && !isLeader) return [];
    const muted = (p.leading?.mutedUntil ?? 0) > now;
    return [
      ...(isLeader && state === "active"
        ? [
            p.role === "moderator"
              ? {
                  label: club ? "Make a member" : "Make a reader",
                  run: fresh(() => role.fire({ ...seat, role: "member" })),
                }
              : {
                  label: "Make co-leader",
                  run: fresh(() => role.fire({ ...seat, role: "moderator" })),
                },
            ...(MONEY_OPEN
              ? [
                  {
                    label: p.leading?.seesMoney ? "Stop showing the earnings" : "Show the earnings",
                    run: fresh(() =>
                      seesMoney.fire({ userId: p.userId, seesMoney: !p.leading?.seesMoney }),
                    ),
                  },
                ]
              : []),
            {
              label: club ? "Hand over the club" : "Hand over the read",
              run: fresh((at) => ask("handOver", p, at, null)),
            },
          ]
        : []),
      muted
        ? { label: "Unmute", run: fresh(() => mute.fire({ ...seat, minutes: 0 })) }
        : {
            label: "Mute for a week",
            run: fresh(() => mute.fire({ ...seat, minutes: 7 * 24 * 60 })),
          },
      {
        label: "Remove",
        run: fresh(
          (at) =>
            void refunds(readId, "removed", p.userId).then((due) => ask("remove", p, at, due)),
        ),
      },
    ];
  }

  return {
    status,
    setStatus,
    list,
    people: list.data?.pages.flatMap((p) => p.people) ?? [],
    pending: writes.some((w) => w.pending),
    error: writes.find((w) => w.error)?.error ?? null,
    ban,
    handOver,
    actions,
  };
}

const CHAPTERS_MOST = 400;

/**
 * "Split by pages", for a print book read by page count: the pages in `parts` runs as near equal as they go, each named for its
 * pages ("Pages 1 to 60"). Nothing when the numbers do not make sense, or are more than a read takes.
 */
export function splitByPages(pages: number, parts: number): string[] {
  if (
    !Number.isInteger(pages) ||
    !Number.isInteger(parts) ||
    parts < 1 ||
    pages < parts ||
    parts > CHAPTERS_MOST
  )
    return [];
  return Array.from({ length: parts }, (_, i) => {
    const from = Math.floor((i * pages) / parts) + 1;
    const to = Math.floor(((i + 1) * pages) / parts);
    return from === to ? `Page ${from}` : `Pages ${from} to ${to}`;
  });
}

/** A book Foxing has no text for, as the leader types it: one chapter title on each line, or the book split by pages. */
export function useListingDraft(onMade: (book: BookRef) => void) {
  const create = useCreateListing();
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [list, setList] = useState("");
  const [pages, setPages] = useState("");
  const [parts, setParts] = useState("");
  const split = splitByPages(Number(pages), Number(parts));
  const chapters = list
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ title: line }));
  const tooMany = Math.max(chapters.length, Number(parts) || 0) > CHAPTERS_MOST;

  return {
    title,
    setTitle,
    author,
    setAuthor,
    list,
    setList,
    pages,
    setPages,
    parts,
    setParts,
    /** Null until the page count and the number of parts make a list; then it replaces what is typed. */
    split: split.length > 0 ? () => setList(split.join("\n")) : null,
    label: create.pending
      ? "Adding..."
      : `Add the book with ${chapters.length} ${chapters.length === 1 ? "chapter" : "chapters"}`,
    disabled: create.pending || !title.trim() || !author.trim() || chapters.length === 0 || tooMany,
    tooMany: tooMany ? `A read takes ${CHAPTERS_MOST} chapters at most.` : null,
    error: create.error,
    async make() {
      const made = await create.run({ title: title.trim(), author: author.trim(), chapters });
      if (made) onMade(made.book);
    },
  };
}

/** What the leader's page says of the read before any tab is opened. */
export function leadFacts(page: LeaderPage) {
  const { read } = page;
  const isLeader = page.seat.role === "owner";
  const over = !!(read.finishedAt ?? read.cancelledAt); // codespell:ignore
  return {
    isLeader,
    over,
    /** Past its last chapter a read counts as finished for its readers; for its leaders it runs until one of them ends it. */
    state: read.state === "finished" && !read.finishedAt ? ("running" as const) : read.state,
    /** The join link's code while it lets people in: a draft's link opens nothing yet, and an ended read takes nobody. */
    joinCode: read.publishedAt && !over ? page.leading.joinCode : null,
    /** What Details offers besides the form and the join link: a pause, the ways to end, and the next read. */
    pauses: !!read.publishedAt && !over && !read.selfPaced,
    ends: isLeader && !over,
    continues: isLeader && !!read.publishedAt,
    // Not asked of read.price: a read made free keeps its paid orders.
    earns: MONEY_OPEN && isLeader && !!read.publishedAt,
    undated: read.selfPaced ? 0 : page.chapters.filter((c) => c.opensAt === null).length,
  };
}

/** What a leader is told about their money, on the web and the phone; the numbers are core's billing config, and a test holds them to it. */
export const LEADER_MONEY_WORDS = {
  keeps:
    "When readers pay for a seat in a read you lead, you keep 90% of what is left after the card fee.",
  paidOut:
    "Foxing pays you at most once a month, as soon as $50 or more is available, and once a year whatever is waiting.",
  givenBack: `${REFUND_FEE} A payment a bank takes back costs you $15 more. Until that money is taken back, and while a bank is deciding, it is held from payouts; what cannot be taken back comes out of your next shares.`,
};

/** Whether Stripe can pay the leader. */
export const PAYOUTS_WORDS = {
  none: "Not set up yet.",
  incomplete: "Stripe is not ready to pay you yet. Continue to see if it needs anything.",
  enabled: "Set up. Stripe can pay you.",
  restricted: "Stripe has paused payouts until you give it what it asks for.",
};

/** One payout, by Stripe's own word for where it is; a word not here is shown as Stripe sent it. */
export const PAYOUT_WORDS: Record<string, string> = {
  pending: "on its way",
  in_transit: "on its way",
  paid: "paid",
  failed: "failed",
  canceled: "canceled",
};

export type ReadEnding = "finish" | "cancel" | "delete";

export const ENDING_LABELS: Record<ReadEnding, string> = {
  finish: "Finish the read",
  cancel: "Cancel the read",
  delete: "Delete the draft",
};

/** What goes back to `who`, as the server just counted it; nothing is said where nobody paid. */
function refundLines(due: RefundsDue | null, who: "They" | "Its readers"): string[] {
  if (!due)
    return [
      "The refunds could not be counted just now. Anyone who paid is refunded what Foxing's terms say they are owed.",
    ];
  if (due.cents === null) return [];
  const { cents, inApp } = due;
  return [
    ...(cents > 0
      ? [`${who} get back ${money(cents, "usd")}${who === "They" ? "" : " in all"}.`]
      : inApp
        ? []
        : ["No refund is owed."]),
    ...(inApp ? ["A seat bought in the app is refunded by its store, which its buyer asks."] : []),
  ];
}

/** A way of ending the read, as it is asked before it is done. */
export function endingWords(kind: ReadEnding, read: ReadInfo, due: RefundsDue | null) {
  const back = refundLines(due, "Its readers");
  const words: Record<ReadEnding, { title: string; body: string[] }> = {
    finish: {
      title: "Finish this read?",
      body: [
        read.selfPaced
          ? "People can still join it and read on their own."
          : "No more chapters open and nobody new can join.",
        `Its readers keep ${read.selfPaced ? "the book" : "the chapters that had opened"}, their notes, and the talk.`,
        ...back,
        ...(due?.cents || due?.inApp
          ? [
              read.selfPaced
                ? "That is for seats paid for in the last 30 days."
                : "That is for chapters that have not opened.",
              "A seat refunded in full ends.",
            ]
          : []),
      ],
    },
    cancel: {
      title: "Cancel this read?",
      body: [
        read.price
          ? "The readers are told, and every seat ends now."
          : "The readers are told. They keep what had opened, to read and not to write in.",
        ...back,
        "This cannot be undone.",
      ],
    },
    delete: {
      title: "Delete this draft?",
      body: ["The draft and its schedule are deleted. This cannot be undone."],
    },
  };
  return { ...words[kind], action: ENDING_LABELS[kind] };
}

/** Removing someone from a read or a club, as it is asked before it is done. */
export const removeWords = (club: boolean, due: RefundsDue | null) => [
  club
    ? "They lose the club's talk and their seat in what it is reading at once, and cannot join again unless you lift the ban."
    : "They lose the book, the notes, and the talk at once, and cannot join again unless you lift the ban.",
  ...refundLines(due, "They"),
];

/** Finish and cancel end a published read; a draft is deleted. */
export const readEndings = (read: ReadInfo): ReadEnding[] =>
  read.publishedAt ? ["finish", "cancel"] : ["delete"];

/** Every payout loaded so far; `first` has the balance and its currency once a page has come. */
export function usePaidOut() {
  const list = useLeaderPayouts();
  const pages = list.data?.pages ?? [];
  return { list, payouts: pages.flatMap((p) => p.payouts), first: pages[0] };
}

/** One line on a report for the read's leaders: what was reported, who wrote it and why, or that Foxing's check held it. Never who reported. */
export const reportedWhat = (r: ReadReport) =>
  `${REPORTED[r.targetType]} by ${personName(r.reported)} · ${
    r.held ? "Held by Foxing's check, nobody has seen it" : reportReason(r.reason)
  }`;

/** What taking reported writing down does, said before it is done. */
export const TAKE_DOWN_WORDS = {
  title: "Take it down?",
  body: [
    "The read's readers stop seeing it at once. Every report of it is closed.",
    "Its writer keeps their seat.",
  ],
  action: "Take it down",
  cancelLabel: "Keep it",
};
