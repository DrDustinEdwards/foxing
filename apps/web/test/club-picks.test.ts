import { describe, expect, it } from "vitest";
import { pickFromTable } from "../app/lib/club-picks.server";

const row = (label: string, author: string, title: string) =>
  `<tr><td>1</td><td>${label}</td><td>${author}</td><td>${title}</td></tr>`;
const table = (...rows: string[]) => `<table id="clublist">${rows.join("")}</table>`;

describe("a BookNotification club page", () => {
  it("gives the pick for the month, with co-authors kept apart", () => {
    const html = table(
      row("October 2026 Pick", "Meg Mason", "Sophie, Standing There"),
      row("July 2026 Pick", "<a>Laura Kamoie</a><br><a>Stephanie Dray</a>", "A Founding Mother"),
      row("June 2026 Pick", "Ana Mar&iacute;a", "It&#8217;s &quot;Fine&quot; &#8211; Again"),
    );
    expect(pickFromTable(html, 7, 2026)).toEqual({
      title: "A Founding Mother",
      author: "Laura Kamoie, Stephanie Dray",
    });
    expect(pickFromTable(html, 6, 2026)).toEqual({
      title: `It's "Fine" \u2013 Again`,
      author: "Ana Mar\u00eda",
    });
    expect(pickFromTable(html, 11, 2026)).toBeNull();
    expect(() => pickFromTable("<main>A new design</main>", 7, 2026)).toThrow(/no table/);
  });

  it("reads a short year, and the entities in a title", () => {
    const html = table(row("July '26 Pick", "A. Writer", "Salt &amp; the Sailor&#8217;s Wife"));
    expect(pickFromTable(html, 7, 2026)).toEqual({
      title: "Salt & the Sailor's Wife",
      author: "A. Writer",
    });
  });
});
