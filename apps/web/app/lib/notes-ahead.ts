/** What the home page's example club says about the notes still shut. Its component and its island both say it. */
export function notesAhead(count: number): string {
  if (count === 0) return "Every note is open.";
  if (count === 1) return "1 more note is waiting in a later chapter.";
  return `${count} more notes are waiting in later chapters.`;
}
