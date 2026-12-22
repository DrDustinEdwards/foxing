import { describe, expect, it } from "vitest";
import { chapterTitleCss, withChapterTitle } from "../src/domain/chapter-title-style";

const PAGE = `<html><head><title>One</title></head><body>\n<p>Text.</p>\n</body></html>`;

describe("a chapter's title, drawn by a style", () => {
  it("goes into the file's head and leaves the text as it was", () => {
    const page = withChapterTitle(PAGE, "One");
    expect(page).toContain(`<style>body::before{content:"One";`);
    expect(page.slice(page.indexOf("<body>"))).toBe(PAGE.slice(PAGE.indexOf("<body>")));
  });

  it("writes anything but letters, digits and spaces as code points, so a title cannot end the style or the markup", () => {
    const css = chapterTitleCss(`"}</style><script>x`);
    expect(css).not.toMatch(/[<>]|"}<|script>/);
    expect(css).toContain(`content:"\\22 \\7d \\3c \\2f style\\3e \\3c script\\3e x"`);
    expect(chapterTitleCss("Chapitre 3 été")).toContain(`content:"Chapitre 3 été"`);
    // Whatever the title, the string between the quotes holds only letters, digits, spaces and code points.
    for (const hostile of [
      `a"b`,
      "a\\b",
      "a\nb",
      "a{b}c",
      "a</style>b",
      "a;b:c",
      "a'b",
      "a\u2028b",
    ]) {
      const inside = /content:"([^"]*)";/.exec(chapterTitleCss(hostile))![1]!;
      expect(inside).toMatch(/^(?:[\p{L}\p{N} ]|\\[0-9a-f]+ )*$/u);
      expect(chapterTitleCss(hostile).split(`"`)).toHaveLength(3);
    }
  });

  it("draws nothing for an empty title or a file with no head", () => {
    expect(withChapterTitle(PAGE, "  ")).toBe(PAGE);
    expect(withChapterTitle("<p>bare</p>", "One")).toBe("<p>bare</p>");
  });
});
