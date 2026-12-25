import { expect, test } from "vitest";
import { pictureUrl, postBlocks, postLink } from "../lib/journal-body";

const text = (spans: object[], more = {}) => ({
  kind: "text",
  spans,
  quote: false,
  indent: 0,
  ...more,
});

test("a post's words keep their emphasis, links and order, without the heading anchors", () => {
  expect(
    postBlocks(
      `<p>In\n<em>Emma</em>, <a href="/books/emma-austen">the <strong>novel</strong></a> &amp; more.<br>Next.</p>
<hr>
<h2 id="x">Why <em>Emma</em>?<a class="heading-anchor" href="#x"><span aria-hidden="true">#</span></a></h2>
<blockquote><p>Handsome, clever, and rich.</p></blockquote>
<ol start="3"><li>One<ul><li>Inner</li></ul></li><li><p>Two</p><p>Still two</p></li></ol>`,
    ),
  ).toEqual([
    text([
      { text: "In " },
      { text: "Emma", italic: true },
      { text: ", " },
      { text: "the ", href: "/books/emma-austen" },
      { text: "novel", href: "/books/emma-austen", bold: true },
      { text: " & more." },
      { text: "\n" },
      { text: "Next." },
    ]),
    { kind: "break" },
    { kind: "heading", level: 2, text: "Why Emma?" },
    text([{ text: "Handsome, clever, and rich." }], { quote: true }),
    text([{ text: "One" }], { indent: 1, mark: "3." }),
    text([{ text: "Inner" }], { indent: 2, mark: "•" }),
    text([{ text: "Two" }], { indent: 1, mark: "4." }),
    text([{ text: "Still two" }], { indent: 1 }),
  ]);
});

test("pictures, code and tables are drawn, and a chart or a film is left to the website", () => {
  expect(
    postBlocks(
      `<figure><picture><source srcset="/a 1x"><img src="/media/journal/a.jpg" alt="A whale" width="800" height="600"></picture><figcaption>The whale</figcaption></figure>
<pre><code>a
  b
</code></pre>
<table><thead><tr><th>Book</th></tr></thead><tbody><tr><td><em>Emma</em></td></tr></tbody></table>
<figure><svg><text>9</text></svg></figure><video src="/v.mp4"></video>`,
    ),
  ).toEqual([
    { kind: "image", src: "/media/journal/a.jpg", alt: "A whale", width: 800, height: 600 },
    text([{ text: "The whale" }]),
    { kind: "code", text: "a\n  b" },
    {
      kind: "table",
      rows: [
        { head: true, cells: [[{ text: "Book" }]] },
        { head: false, cells: [[{ text: "Emma", italic: true }]] },
      ],
    },
    { kind: "web" },
  ]);
});

test.each([
  ["/books/emma-austen", { screen: "/book/emma-austen" }],
  ["https://foxing.app/journal/on-emma?x=1#top", { screen: "/journal/on-emma" }],
  ["/authors/jane-austen/", { screen: "/author/jane-austen" }],
  ["/journal/archive", { url: "https://foxing.app/journal/archive" }],
  ["/books/emma-austen/talk", { url: "https://foxing.app/books/emma-austen/talk" }],
  ["https://foxing.app.example.com/books/x", { url: "https://foxing.app.example.com/books/x" }],
  ["https://www.gutenberg.org/ebooks/84", { url: "https://www.gutenberg.org/ebooks/84" }],
  ["#sources", null],
  ["tel:5550100", null],
])("a link to %s", (href, to) => {
  expect(postLink(href)).toEqual(to);
});

test.each([
  ["/media/fox.png", "https://foxing.app/media/fox.png"],
  ["//images.example.org/fox.png", "https://images.example.org/fox.png"],
  ["https://images.example.org/fox.png", "https://images.example.org/fox.png"],
])("a picture at %s is asked for at %s", (src, url) => {
  expect(pictureUrl(src)).toBe(url);
});
