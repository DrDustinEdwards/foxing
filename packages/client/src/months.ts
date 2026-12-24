// Month labels, January first, indexed by Date#getMonth().
export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
export const MONTH_ABBR = MONTH_NAMES.map((m) => m.slice(0, 3));

/** "May 2026", or the year alone when the month is not known. */
export const monthText = (year: number, month: number | null, names = MONTH_NAMES) =>
  [month && names[month - 1], year].filter(Boolean).join(" ");
