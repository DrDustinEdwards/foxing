// The face of a book's text: Source Serif 4 in place of the book's own, as a style sheet Readium adds to each page it may change.
import type { IInjectable, IInjectableRule } from "@readium/navigator";

/**
 * Languages whose letters are all in our Source Serif 4 latin files, which hold Western European Latin alone (Capsomer css/fonts-source-serif-4.css).
 * Any other, Polish and Turkish included, would draw some letters in it and the rest in another face, so it keeps the book's own.
 */
const BOOK_FACE_LANGUAGES = new Set(
  "af ca da de en es et eu fi fo fr ga gd gl id is it la lb ms nb nl nn no pt sq sv sw tl".split(
    " ",
  ),
);

/** Capsomer's split of the latin file: plain English downloads the core file alone, an accented letter brings the rest. */
const CORE =
  "U+0000-007E,U+00A0,U+00A9,U+00AE,U+00B0,U+00B2,U+00B5,U+00B7,U+00D7,U+0304,U+0308,U+0329,U+2013-2014,U+2018-2019,U+201C-201D,U+2022,U+2026,U+2032,U+2212";
const REST =
  "U+007F-009F,U+00A1-00A8,U+00AA-00AD,U+00AF,U+00B1,U+00B3-00B4,U+00B6,U+00B8-00D6,U+00D8-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-2012,U+2015-2017,U+201A-201B,U+201E-2021,U+2023-2025,U+2027-2031,U+2033-206F,U+20AC,U+2122,U+2191,U+2193,U+2215,U+FEFF,U+FFFD";

/** The four files, as absolute addresses: a blob: style sheet has no address of its own to resolve against. */
export interface BookFaceFiles {
  core: { normal: string; italic: string };
  rest: { normal: string; italic: string };
}

/** Whether a page is set in the book face. Not a fixed-layout one (its viewport is a size in pixels), whose words are placed for the book's own face. */
export function takesBookFace(language: string, viewport: string): boolean {
  if (/\b(?:width|height)\s*=\s*\d/i.test(viewport)) return false;
  try {
    return BOOK_FACE_LANGUAGES.has(new Intl.Locale(language.trim().replaceAll("_", "-")).language);
  } catch {
    return false;
  }
}

/** `language` is the book's, for a page that names none. */
export function bookFaceRule(files: BookFaceFiles, language: string): IInjectableRule {
  // The selectors are ReadiumCSS's own for a reader's chosen font (--USER__fontFamily), less its attribute, so a choice added
  // later wins over this. Not that setting itself: Readium puts it on every page, whatever the page's language or layout.
  // `revert` drops the book's families and keeps the browser's own, so code stays monospace. Drawings keep their lettering.
  const faces = (["core", "rest"] as const).flatMap((part) =>
    Object.entries(files[part]).map(
      ([style, file]) =>
        `@font-face{font-family:"Source Serif 4";font-style:${style};font-weight:200 900;font-display:block;src:url("${file}") format("woff2");unicode-range:${part === "core" ? CORE : REST}}`,
    ),
  );
  const css = `${faces.join("")}:root{font-family:"Source Serif 4",Georgia,serif!important}:root *:not(svg,svg *){font-family:revert!important}`;
  const sheet: IInjectable = {
    id: "foxing-book-face",
    as: "link",
    rel: "stylesheet",
    target: "head",
    blob: new Blob([css], { type: "text/css" }),
    condition: (page) => {
      const named = [page.documentElement, page.body]
        .map((el) => el.getAttribute("lang") || el.getAttribute("xml:lang"))
        .find(Boolean);
      return takesBookFace(
        named ?? language,
        page.querySelector('meta[name="viewport"]')?.getAttribute("content") ?? "",
      );
    },
  };
  return { resources: [/.*/], append: [sheet] };
}

/**
 * A Standard Ebooks drawing of black on nothing is turned over by the book's own style sheet when the device is dark, so
 * on a light page under a dark device it is white on white. It follows the reader's page instead, which ReadiumCSS names
 * in the root's style. A realistic drawing is not turned over: on a dark page it stands on the text's color.
 */
export function drawingRule(darkPage: string): IInjectableRule {
  const drawing = "img.epub-type-contains-word-se-image-color-depth-black-on-transparent";
  const realistic = ".epub-type-contains-word-se-image-style-realistic";
  const dark = `:root[style*="${darkPage}"] ${drawing}`;
  // Readium marks a selection in pale blue on every theme, which light words do not stand out on.
  const css = `:root[style*="${darkPage}"] ::selection{color:${darkPage}!important}:root ${drawing}{filter:none!important}:root ${drawing}${realistic}{background:transparent!important}${dark}:not(${realistic}){filter:invert(100%)!important}${dark}${realistic}{background:currentColor!important}`;
  const sheet: IInjectable = {
    id: "foxing-drawings",
    as: "link",
    rel: "stylesheet",
    target: "head",
    blob: new Blob([css], { type: "text/css" }),
  };
  return { resources: [/.*/], append: [sheet] };
}
