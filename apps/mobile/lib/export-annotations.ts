import { toCsv } from "@dustinedwards/site-runtime/csv";

interface ExportableHighlight {
  text: string;
  note: string | null;
  color: string | null;
  chapter: string | null;
}

export function exportAsText(
  highlights: ExportableHighlight[],
  bookTitle: string,
  author: string,
): string {
  const lines: string[] = [];
  lines.push(`${bookTitle}${author ? `, ${author}` : ""}`);
  lines.push("");
  for (const h of highlights) {
    if (h.chapter) lines.push(`Chapter: ${h.chapter}`);
    lines.push(`"${h.text.trim()}"`);
    if (h.note && h.note.trim()) lines.push(h.note.trim());
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}

export function exportAsCsv(
  highlights: ExportableHighlight[],
  bookTitle: string,
  author: string,
): string {
  // The book is in its own columns: a row above the header would be read as the header.
  const header = ["Book", "Author", "Chapter", "Highlight", "Note", "Color"];
  const rows = highlights.map((h) => [
    bookTitle,
    author,
    h.chapter ?? "",
    h.text,
    h.note ?? "",
    h.color ?? "",
  ]);
  return toCsv(header, rows);
}

export function exportAsMarkdown(
  highlights: ExportableHighlight[],
  bookTitle: string,
  author: string,
): string {
  const lines: string[] = [];
  lines.push(`# ${bookTitle}, Highlights`);
  if (author) lines.push(`*${author}*`);
  lines.push("");

  let currentChapter: string | null = null;
  for (const h of highlights) {
    const chapter = h.chapter ?? "Unsorted";
    if (chapter !== currentChapter) {
      currentChapter = chapter;
      lines.push(`## ${chapter}`);
      lines.push("");
    }
    const quoted = h.text
      .trim()
      .split("\n")
      .map((l) => `> ${l}`)
      .join("\n");
    lines.push(quoted);
    if (h.note && h.note.trim()) {
      lines.push("");
      lines.push(h.note.trim());
    }
    lines.push("");
    lines.push("---");
    lines.push("");
  }
  while (
    lines.length > 0 &&
    (lines[lines.length - 1] === "" || lines[lines.length - 1] === "---")
  ) {
    lines.pop();
  }
  return lines.join("\n") + "\n";
}
