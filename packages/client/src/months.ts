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

/** A year as it is written: "1813", or "800 BC" before the common era. */
export const yearText = (year: number) => (year < 0 ? `${-year} BC` : String(year));

/** "May 2026", or the year alone when the month is not known. */
export const monthText = (year: number, month: number | null, names = MONTH_NAMES) =>
  [month && names[month - 1], year].filter(Boolean).join(" ");
