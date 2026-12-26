/** A year as it is written: "1813", or "800 BC" before the common era. */
export const yearText = (year: number) => (year < 0 ? `${-year} BC` : String(year));

/** A book's date as its pages show it, or null when none is known. */
export const bookDate = (book: { publicationYear?: number | null; yearLabel?: string | null }) =>
  book.yearLabel || (book.publicationYear ? yearText(book.publicationYear) : null);

/** A book's series and its place in it as its pages show them, "Dune, book 1", or null for a book in none. */
export const seriesText = (book: { seriesName?: string | null; seriesOrder?: number | null }) =>
  book.seriesName
    ? `${book.seriesName}${book.seriesOrder ? `, book ${book.seriesOrder}` : ""}`
    : null;
