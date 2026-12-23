// How much a reader read while a book was open, counted page by page the same way on the phone and the web.

/** What a stretch of reading has come to. */
export interface Tally {
  startedAt: number;
  /** When the page in view was turned to. */
  pageAt: number;
  /** Words on the page in view; 0 when unknown. */
  pageWords: number;
  pagesRead: number;
  /** The last few pages' speeds, in words a minute. */
  speeds: number[];
}

/** The longest one page is read for: past this the reader has left it open and gone. */
const LONGEST_PAGE = 10 * 60_000;

export const startTally = (now: number): Tally => ({
  startedAt: now,
  pageAt: now,
  pageWords: 0,
  pagesRead: 0,
  speeds: [],
});

/** The reader is back at the app: the time away was not reading. */
export const resume = (tally: Tally, now: number): Tally => ({
  ...tally,
  startedAt: now,
  pageAt: now,
});

/** Another page is in view. One read to its end counts, and its speed when it is one a person reads at; one jumped from does not. After a long time on one page the stretch starts again here. */
export function turnPage(tally: Tally, now: number, words: number, jumped: boolean): Tally {
  const spent = now - tally.pageAt;
  const left = spent > LONGEST_PAGE;
  const startedAt = left ? now : tally.startedAt;
  const page = { ...tally, startedAt, pageAt: now, pageWords: words };
  if (jumped) return page;
  const seconds = spent / 1000;
  const speed = (tally.pageWords / seconds) * 60;
  const readable = seconds > 5 && !left && speed > 30 && speed < 1500;
  return {
    ...page,
    pagesRead: tally.pagesRead + 1,
    speeds: readable ? [...tally.speeds.slice(-4), speed] : tally.speeds,
  };
}

export const averageSpeed = ({ speeds }: Tally): number | null =>
  speeds.length > 0 ? Math.round(speeds.reduce((a, b) => a + b, 0) / speeds.length) : null;

/** The stretch as a reading session, and the next one's start. With no page turned there is none yet, and the stretch goes on. */
export function closeStretch(tally: Tally, now: number) {
  if (tally.pagesRead === 0) return { session: null, tally };
  const last = tally.speeds.at(-1);
  return {
    session: {
      startedAt: tally.startedAt,
      // A computer that slept with the book open closes its stretch only on waking.
      endedAt: Math.min(now, tally.pageAt + LONGEST_PAGE),
      pagesRead: tally.pagesRead,
      avgWpm: averageSpeed(tally),
      lastWpm: last === undefined ? null : Math.round(last),
    },
    tally: { ...tally, startedAt: now, pagesRead: 0 },
  };
}
