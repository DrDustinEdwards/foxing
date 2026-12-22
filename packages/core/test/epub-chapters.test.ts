import { describe, expect, it } from "vitest";
import { extractChapters } from "../src/domain/epub-chapters";

const prose = (words = 80) => `<p>${"word ".repeat(words)}</p>`;
const page = (body: string) =>
  `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Not counted</title></head><body>${body}</body></html>`;
const nav = (list: string) =>
  page(
    `<nav epub:type="landmarks"><ol><li><a href="a.xhtml">Start</a></li></ol></nav><nav epub:type="toc"><ol>${list}</ol></nav>`,
  );
const link = (href: string, title: string, inner = "") =>
  `<li><a href="${href}">${title}</a>${inner && `<ol>${inner}</ol>`}</li>`;
const point = (src: string, title: string, inner = "") =>
  `<navPoint><navLabel><text>${title}</text></navLabel><content src="${src}"/>${inner}</navPoint>`;

interface Fixture {
  /** Spine files by name as written in the package file; a null body is a file the archive does not have. */
  spine: Record<string, string | null>;
  nav?: string;
  ncx?: string;
  nonLinear?: string[];
}

function extract({ spine, nav: navList, ncx, nonLinear = [] }: Fixture) {
  const names = Object.keys(spine);
  const files = new Map<string, string>([
    [
      "META-INF/container.xml",
      `<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`,
    ],
    [
      "OEBPS/content.opf",
      `<package><metadata><dc:title>Book</dc:title></metadata><manifest>
        <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
        <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
        ${names.map((n, i) => `<item id="f${i}" href="${n}" media-type="application/xhtml+xml"/>`).join("")}
      </manifest><spine>${names
        .map((n, i) => `<itemref idref="f${i}"${nonLinear.includes(n) ? ' linear="no"' : ""}/>`)
        .join("")}</spine></package>`,
    ],
  ]);
  for (const [name, body] of Object.entries(spine))
    if (body !== null) files.set(`OEBPS/${decodeURIComponent(name)}`, page(body));
  if (navList !== undefined) files.set("OEBPS/nav.xhtml", nav(navList));
  if (ncx !== undefined) files.set("OEBPS/toc.ncx", `<ncx><navMap>${ncx}</navMap></ncx>`);
  return extractChapters(async (path) => files.get(path) ?? null);
}

const titles = (r: Awaited<ReturnType<typeof extract>>) => r.chapters.map((c) => c.title);
const body = (r: Awaited<ReturnType<typeof extract>>) =>
  r.chapters.filter((c) => c.isBody).map((c) => c.title);

describe("extractChapters: where the contents come from", () => {
  it("takes the nav's toc before the NCX, and not its landmarks", async () => {
    const r = await extract({
      spine: { "a.xhtml": prose(), "b.xhtml": prose() },
      nav: link("a.xhtml", "One") + link("b.xhtml", "Salt &amp; <i>Sea</i>"),
      ncx: point("a.xhtml", "Old"),
    });
    expect(r.source).toBe("nav");
    expect(r.readingOrder).toEqual(["OEBPS/a.xhtml", "OEBPS/b.xhtml"]);
    expect(r.chapters).toEqual([
      { title: "One", href: "OEBPS/a.xhtml", fragment: null, startProgression: 0, isBody: true },
      {
        title: "Salt & Sea",
        href: "OEBPS/b.xhtml",
        fragment: null,
        startProgression: 0,
        isBody: true,
      },
    ]);
  });

  it("falls back to the NCX, keeping a chapter named only by a number", async () => {
    const r = await extract({
      spine: { "a.xhtml": prose(), "b.xhtml": prose() },
      ncx: point("a.xhtml", "1") + point("b.xhtml", "2 &#8212; Home"),
    });
    expect(r.source).toBe("ncx");
    expect(titles(r)).toEqual(["1", "2 \u2014 Home"]);
  });

  it("skips a nav that lists only a cover for an NCX with chapters", async () => {
    const r = await extract({
      spine: { "cover.xhtml": "", "a.xhtml": prose() },
      nav: link("cover.xhtml", "Cover"),
      ncx: point("a.xhtml", "One"),
    });
    expect([r.source, titles(r)]).toEqual(["ncx", ["One"]]);
  });

  it("without contents makes one chapter a file, by first heading, else Section n", async () => {
    const r = await extract({
      spine: {
        "a.xhtml": `<h2>The <em>First</em><br/>Day</h2><h3>Later</h3>${prose()}`,
        "b.xhtml": prose(),
        "pop.xhtml": prose(),
      },
      nonLinear: ["pop.xhtml"],
    });
    expect([r.source, titles(r)]).toEqual(["spine", ["The First Day", "Section 2"]]);
  });
});

describe("extractChapters: where a chapter starts", () => {
  it("places several chapters in one file by the text before each anchor", async () => {
    const r = await extract({
      spine: {
        "a.xhtml": `<p id="one">${"abcd ".repeat(75)}</p><a name="two"/><p>${"abcd ".repeat(225)}</p>`,
      },
      nav: link("a.xhtml#one", "One") + link("a.xhtml#two", "Two"),
    });
    expect(r.chapters.map((c) => c.fragment)).toEqual(["one", "two"]);
    expect(r.chapters[0].startProgression).toBe(0);
    expect(r.chapters[1].startProgression).toBeCloseTo(0.25, 3);
  });

  it("counts a chapter's words across its files, and its files stay in the reading order", async () => {
    const r = await extract({
      spine: { "a.xhtml": prose(30), "a2.xhtml": prose(30), "b.xhtml": prose() },
      nav: link("a.xhtml", "One") + link("b.xhtml", "Two"),
    });
    expect(body(r)).toEqual(["One", "Two"]);
    expect(r.readingOrder).toHaveLength(3);
  });

  it("puts an entry whose anchor is missing at the start of its file, once", async () => {
    const r = await extract({
      spine: { "a.xhtml": prose() },
      nav: link("a.xhtml#gone", "One") + link("a.xhtml#lost", "Two"),
    });
    expect(r.chapters).toHaveLength(1);
    expect(r.chapters[0]).toMatchObject({ title: "One", fragment: null, startProgression: 0 });
  });

  it("drops entries for files the book does not have", async () => {
    const r = await extract({
      spine: { "a.xhtml": prose(), "lost.xhtml": null },
      nav: link("a.xhtml", "One") + link("lost.xhtml", "Lost") + link("never.xhtml", "Never"),
    });
    expect(titles(r)).toEqual(["One"]);
  });

  it("matches encoded, accented and badly encoded names", async () => {
    const r = await extract({
      spine: { "caf%C3%A9%201.xhtml": prose(), "b.xhtml": `<p id="été">${prose()}</p>` },
      nav: link("cafe\u0301 1.xhtml", "One") + link("b.xhtml#%C3%A9t%C3%A9", "Two"),
    });
    expect(r.chapters.map((c) => [c.href, c.fragment])).toEqual([
      ["OEBPS/caf\u00e9 1.xhtml", null],
      ["OEBPS/b.xhtml", "été"],
    ]);
    const bad = await extract({
      spine: { "a.xhtml": prose() },
      nav: link("100%.xhtml", "Bad") + link("../OEBPS/./a.xhtml", "One"),
    });
    expect(titles(bad)).toEqual(["One"]);
  });

  it("keeps chapters that share a title, and sorts by reading order", async () => {
    const r = await extract({
      spine: { "a.xhtml": prose(), "b.xhtml": prose(), "c.xhtml": prose() },
      nav: link("c.xhtml", "Last") + link("a.xhtml", "Anna") + link("b.xhtml", "Anna"),
    });
    expect(r.chapters.map((c) => c.href.at(6))).toEqual(["a", "b", "c"]);
    expect(titles(r)).toEqual(["Anna", "Anna", "Last"]);
  });
});

describe("extractChapters: nested contents", () => {
  it("lists parts and their chapters, the part as not body", async () => {
    const r = await extract({
      spine: { "p.xhtml": "<h1>Part One</h1>", "a.xhtml": prose(), "b.xhtml": prose() },
      nav: link("p.xhtml", "Part One", link("a.xhtml", "Dawn") + link("b.xhtml", "Dusk")),
    });
    expect(titles(r)).toEqual(["Part One", "Dawn", "Dusk"]);
    expect(body(r)).toEqual(["Dawn", "Dusk"]);
  });

  it("keeps the chapters of a part heading that has no link of its own", async () => {
    const r = await extract({
      spine: { "a.xhtml": prose(), "b.xhtml": prose(), "c.xhtml": prose() },
      nav: `${link("a.xhtml", "Prologue")}<li><span>The Sea</span><ol>${link("b.xhtml", "Dawn")}${link("c.xhtml", "Dusk")}</ol></li>`,
    });
    expect(titles(r)).toEqual(["Prologue", "Dawn", "Dusk"]);
  });

  it("keeps the chapter when a part starts at the same place", async () => {
    const r = await extract({
      spine: { "a.xhtml": prose(), "b.xhtml": prose() },
      ncx: point("a.xhtml", "Book I", point("a.xhtml", "Dawn") + point("b.xhtml", "Dusk")),
    });
    expect(titles(r)).toEqual(["Dawn", "Dusk"]);
  });

  it("leaves out the sections inside a chapter", async () => {
    const section = (id: string) => `<h3 id="${id}">Section</h3>${prose()}`;
    const r = await extract({
      spine: {
        "a.xhtml": section("s1") + section("s2"),
        "b.xhtml": `<h2>I. A Scandal</h2>${section("s1")}${section("s2")}`,
        "c.xhtml": `<h2>On Salt</h2>${prose()}${section("s1")}`,
        "d.xhtml": prose(),
        "e.xhtml": prose(),
      },
      nav:
        link("a.xhtml", "Chapter 1", link("a.xhtml#s1", "Early") + link("a.xhtml#s2", "Late")) +
        link("b.xhtml", "I. A Scandal", link("b.xhtml#s1", "I.") + link("b.xhtml#s2", "II.")) +
        link("c.xhtml", "On Salt", link("c.xhtml#s1", "Mines")) +
        link("d.xhtml", "On Sand") +
        link("e.xhtml", "On Sugar"),
    });
    expect(titles(r)).toEqual(["Chapter 1", "I. A Scandal", "On Salt", "On Sand", "On Sugar"]);
  });

  it("keeps a numbered run under one name as chapters, though its heading has an opening of its own", async () => {
    const canto = (id: string) => `<h3 id="${id}">Canto</h3>${prose()}`;
    const r = await extract({
      spine: {
        "a.xhtml": `<h2>Inferno</h2>${prose()}${canto("c1")}${canto("c2")}${canto("c3")}`,
        "b.xhtml": prose(),
        "c.xhtml": prose(),
        "d.xhtml": prose(),
        "e.xhtml": prose(),
      },
      nav:
        link(
          "a.xhtml",
          "Inferno",
          link("a.xhtml#c1", "Canto I") +
            link("a.xhtml#c2", "Canto II") +
            link("a.xhtml#c3", "Canto III"),
        ) +
        link("b.xhtml", "Notes on the Text") +
        link("c.xhtml", "Afterword") +
        link("d.xhtml", "A Life") +
        link("e.xhtml", "Sources"),
    });
    expect(titles(r).slice(0, 4)).toEqual(["Inferno", "Canto I", "Canto II", "Canto III"]);
  });

  it("does not take the book's own title, over a long title page, for one big chapter", async () => {
    const r = await extract({
      spine: {
        "a.xhtml": `<h1>Tales</h1>${prose()}<h2 id="x">Dawn</h2>${prose()}`,
        "b.xhtml": prose(),
      },
      nav: link("a.xhtml", "Tales", link("a.xhtml#x", "Dawn") + link("b.xhtml", "Dusk")),
    });
    expect(body(r)).toEqual(["Dawn", "Dusk"]);
  });
});

describe("extractChapters: body chapters", () => {
  it("is not body for front and back matter or under 50 words, unless the title says chapter", async () => {
    const r = await extract({
      spine: {
        "t.xhtml": prose(),
        "e.xhtml": prose(10),
        "a.xhtml": prose(),
        "b.xhtml": prose(5),
        "n.xhtml": prose(500),
        "l.xhtml": prose(500),
      },
      nav:
        link("t.xhtml", "Title Page") +
        link("e.xhtml", "Epigraph") +
        link("a.xhtml", "Dawn") +
        link("b.xhtml", "Chapter XVIII") +
        link("n.xhtml", "NOTES") +
        link("l.xhtml", "THE FULL PROJECT GUTENBERG™ LICENSE"),
    });
    expect(body(r)).toEqual(["Dawn", "Chapter XVIII"]);
    expect(r.chapters).toHaveLength(6);
  });

  it("goes by title alone in a book of pictures, and counts Chinese by the character", async () => {
    const pictures = await extract({
      spine: { "c.xhtml": "<img/>", "a.xhtml": "<img/>" },
      nav: link("c.xhtml", "Cover") + link("a.xhtml", "The Fox"),
    });
    expect(body(pictures)).toEqual(["The Fox"]);
    const chinese = await extract({
      spine: { "a.xhtml": `<p>${"学而时习之".repeat(20)}</p>`, "b.xhtml": "<p>学而</p>" },
      nav: link("a.xhtml", "学而") + link("b.xhtml", "为政"),
    });
    expect(body(chinese)).toEqual(["学而"]);
  });
});
