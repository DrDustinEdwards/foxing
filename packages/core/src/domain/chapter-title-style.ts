// A release chapter's title is drawn above its text by a style, never written into the stored file: a rename shows at once and no
// note's place moves. The web reader adds the rule as a style sheet; a packed EPUB carries it in each chapter file's head, for readers
// that cannot be styled from outside (the phone's). One rule, so the page looks the same in both.

/** The rule for one chapter file, or "" for a title with nothing to draw. */
export function chapterTitleCss(title: string): string {
  // Every character but letters, digits and spaces goes in as its code point, so nothing in a title can end the string or the style.
  const text = title
    .trim()
    .replace(/[^\p{L}\p{N} ]/gu, (c) => `\\${c.codePointAt(0)!.toString(16)} `);
  return text
    ? `body::before{content:"${text}";display:block;margin:1em 0 1.5em;font-size:1.5em;font-weight:600;line-height:1.25;text-align:start;text-indent:0;break-after:avoid}`
    : "";
}

/** A chapter file with the rule in its head. The text is untouched. */
export function withChapterTitle(document: string, title: string): string {
  const css = chapterTitleCss(title);
  const at = document.indexOf("</head>");
  return !css || at < 0
    ? document
    : `${document.slice(0, at)}<style>${css}</style>${document.slice(at)}`;
}
