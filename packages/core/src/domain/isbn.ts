// A book's ISBN, in its old length of 10 or its present one of 13: checked by its last digit, and held without the spaces and
// hyphens that a reader, a file, and a catalog each put in their own places.

export function normalizeIsbn(raw: string | null | undefined): string {
  return (raw ?? "").replace(/[\s-]/g, "").toUpperCase();
}

export function isValidIsbn10(isbn: string): boolean {
  if (!/^\d{9}[\dX]$/.test(isbn)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (isbn[i] === "X" ? 10 : Number(isbn[i])) * (10 - i);
  return sum % 11 === 0;
}

export function isValidIsbn13(isbn: string): boolean {
  if (!/^\d{13}$/.test(isbn)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += Number(isbn[i]) * (i % 2 === 0 ? 1 : 3);
  return sum % 10 === 0;
}

export function isbn10To13(isbn10: string): string | null {
  if (!isValidIsbn10(isbn10)) return null;
  const body = `978${isbn10.slice(0, 9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(body[i]) * (i % 2 === 0 ? 1 : 3);
  return `${body}${(10 - (sum % 10)) % 10}`;
}

export type Isbn = { isbn13: string; isbn: string | null };

/** The ISBN that `text` is, in both lengths; null for anything else. Only a 978 one has a length of 10. */
export function readIsbn(text: string | null | undefined): Isbn | null {
  const raw = normalizeIsbn(text);
  const isbn13 = isValidIsbn13(raw) ? raw : isbn10To13(raw);
  if (!isbn13) return null;
  if (!isbn13.startsWith("978")) return { isbn13, isbn: null };
  const body = isbn13.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(body[i]) * (10 - i);
  const check = (11 - (sum % 11)) % 11;
  return { isbn13, isbn: `${body}${check === 10 ? "X" : check}` };
}
