// The face of a book's text: Literata in place of the book's own, as a style sheet Readium adds to each page it may change.
import type { IInjectable, IInjectableRule } from "@readium/navigator";

/**
 * Languages whose letters are all in our Literata files, which hold Western European Latin alone (Capsomer css/fonts-literata.css).
 * Any other, Polish and Turkish included, would draw some letters in Literata and the rest in another face, so it keeps the book's own.
 */
const LITERATA_LANGUAGES = new Set(
  "af ca da de en es et eu fi fo fr ga gd gl id is it la lb ms nb nl nn no pt sq sv sw tl".split(
    " ",
  ),
);

/** Whether a page is set in Literata. Not a fixed-layout one (its viewport is a size in pixels), whose words are placed for the book's own face. */
export function takesLiterata(language: string, viewport: string): boolean {
  if (/\b(?:width|height)\s*=\s*\d/i.test(viewport)) return false;
  try {
    return LITERATA_LANGUAGES.has(new Intl.Locale(language.trim().replaceAll("_", "-")).language);
  } catch {
    return false;
  }
}

/** `language` is the book's, for a page that names none. The two files are absolute addresses: a blob: style sheet has no address of its own to resolve against. */
export function literataRule(
  files: { normal: string; italic: string },
  language: string,
): IInjectableRule {
  // The selectors are ReadiumCSS's own for a reader's chosen font (--USER__fontFamily), less its attribute, so a choice added
  // later wins over this. Not that setting itself: Readium puts it on every page, whatever the page's language or layout.
  // `revert` drops the book's families and keeps the browser's own, so code stays monospace. Drawings keep their lettering.
  const faces = Object.entries(files).map(
    ([style, file]) =>
      `@font-face{font-family:Literata;font-style:${style};font-weight:400 700;font-display:block;src:url("${file}") format("woff2")}`,
  );
  const css = `${faces.join("")}:root{font-family:Literata,Georgia,serif!important}:root *:not(svg,svg *){font-family:revert!important}`;
  const sheet: IInjectable = {
    id: "foxing-literata",
    as: "link",
    rel: "stylesheet",
    target: "head",
    blob: new Blob([css], { type: "text/css" }),
    condition: (page) => {
      const named = [page.documentElement, page.body]
        .map((el) => el.getAttribute("lang") || el.getAttribute("xml:lang"))
        .find(Boolean);
      return takesLiterata(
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
