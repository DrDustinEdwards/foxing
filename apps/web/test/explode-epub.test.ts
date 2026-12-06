import JSZip from "jszip";
import { describe, expect, it } from "vitest";

// The script runs under node with .ts import paths, which this project's tsconfig refuses, so it is loaded by a
// variable path (not type-checked here) and given the one shape these tests read.
type Exploded = {
  manifest: {
    metadata: { title: string };
    readingOrder: { href: string }[];
    resources: { href: string }[];
    toc: { title: string }[];
  };
};
const explodeEpub = async (buf: Buffer): Promise<Exploded> => {
  const path = new URL("../../../scripts/explode-epubs/lib.ts", import.meta.url).pathname;
  return (
    (await import(/* @vite-ignore */ path)) as { explodeEpub: (b: Buffer) => Promise<Exploded> }
  ).explodeEpub(buf);
};

// A small EPUB 2 in memory: two titles, a part holding a chapter in the NCX, and a spine item that is not linear.
async function epub(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "META-INF/container.xml",
    `<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`,
  );
  zip.file(
    "OEBPS/content.opf",
    `<package><metadata>
       <dc:title>First Title</dc:title><dc:title>Second Title</dc:title>
       <dc:language>en</dc:language><dc:identifier>id-1</dc:identifier>
     </metadata>
     <manifest>
       <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
       <item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
       <item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/>
       <item id="notes" href="notes.xhtml" media-type="application/xhtml+xml"/>
     </manifest>
     <spine><itemref idref="c1"/><itemref idref="c2"/><itemref idref="notes" linear="no"/></spine></package>`,
  );
  zip.file(
    "OEBPS/toc.ncx",
    `<ncx><navMap>
       <navPoint id="p1"><navLabel><text>Part One</text></navLabel><content src="c1.xhtml"/>
         <navPoint id="p1a"><navLabel><text>Chapter Two</text></navLabel><content src="c2.xhtml"/></navPoint>
       </navPoint>
     </navMap></ncx>`,
  );
  for (const f of ["c1", "c2", "notes"])
    zip.file(`OEBPS/${f}.xhtml`, `<html><body><p>${f} text</p></body></html>`);
  return zip.generateAsync({ type: "nodebuffer" });
}

describe("explodeEpub", () => {
  it("takes the first of repeated titles instead of falling back to Untitled", async () => {
    const { manifest } = await explodeEpub(await epub());
    expect(manifest.metadata.title).toBe("First Title");
  });

  it("keeps a non-linear spine item reachable as a resource, outside the reading order", async () => {
    const { manifest } = await explodeEpub(await epub());
    expect(manifest.readingOrder.map((l) => l.href)).toEqual(["OEBPS/c1.xhtml", "OEBPS/c2.xhtml"]);
    expect(manifest.resources.map((l) => l.href)).toContain("OEBPS/notes.xhtml");
    expect(manifest.resources.map((l) => l.href)).not.toContain("OEBPS/c1.xhtml");
  });

  it("includes chapters nested inside an NCX part in the contents", async () => {
    const { manifest } = await explodeEpub(await epub());
    expect(manifest.toc.map((t) => t.title)).toEqual(["Part One", "Chapter Two"]);
  });
});
