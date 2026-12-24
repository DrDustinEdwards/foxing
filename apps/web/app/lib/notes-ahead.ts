/** What the home page's example club says about the notes still shut. Its component and its island both say it. */
export function notesAhead(count: number): string {
  if (count === 0) return "Every note is open.";
  if (count === 1) return "One more note is ahead of you. It opens when you get there.";
  return `${count} more notes are ahead of you. They open as you read.`;
}
