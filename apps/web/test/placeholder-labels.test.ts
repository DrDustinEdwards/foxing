import { describe, expect, it } from "vitest";

// A placeholder is not a name: it vanishes on input and screen readers do not reliably announce it. Every
// <input> or <textarea> that has one must also be named by aria-label / aria-labelledby, or sit inside a <label>. Only literal
// tags are read: a component that takes a placeholder (Combobox, SearchSuggest, CommandMenu) requires a label of its caller.
const files = import.meta.glob<string>("../app/**/*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("controls named only by a placeholder", () => {
  it("none in the app", () => {
    const bare: string[] = [];
    for (const [file, text] of Object.entries(files)) {
      for (const match of text.matchAll(/<(input|textarea)\b([\s\S]*?)\/>/g)) {
        const attrs = match[2];
        if (!/\bplaceholder=/.test(attrs)) continue;
        if (/\baria-label(ledby)?=/.test(attrs)) continue;
        const before = text.slice(0, match.index);
        if (before.lastIndexOf("<label") > before.lastIndexOf("</label>")) continue;
        const line = before.split("\n").length;
        bare.push(`${file}:${line}`);
      }
    }
    expect(bare).toEqual([]);
  });
});
