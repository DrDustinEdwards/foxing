// Open Library and Wikidata as the suites know them, in place of the network: no test asks the real ones.
import { vi } from "vitest";

export type Doc = {
  key: string;
  title: string;
  author_name?: string[];
  first_publish_year?: number;
  cover_i?: number;
  number_of_pages_median?: number;
  /** Not a field the search answers: the ISBNs of the work's editions, which `q=isbn:` finds it by. */
  isbn?: string[];
};
export const tomLake: Doc = {
  key: "/works/OL31098954W",
  title: "Tom Lake",
  author_name: ["Ann Patchett"],
  first_publish_year: 2023,
  cover_i: 13454692,
  number_of_pages_median: 309,
  isbn: ["9780063327528"],
};

const png = new Uint8Array(2048);
png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * A search answers `docs`, a work's own key or one of its ISBNs answers that work, and a cover is a picture. Wikidata answers
 * `series` for every work, nothing without one, and an error when it is "down". Every address asked is returned, in order.
 */
export function openLibrary(docs: Doc[], series?: { name: string; n?: string } | "down") {
  const asked: { url: string; agent: string | null }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (address: string, init?: RequestInit) => {
      const url = new URL(address);
      asked.push({ url: address, agent: new Headers(init?.headers).get("User-Agent") });
      if (url.host === "covers.openlibrary.org") return new Response(png);
      if (url.host === "query.wikidata.org") {
        if (series === "down") return new Response("down", { status: 503 });
        const part = series && {
          name: { "xml:lang": "en", type: "literal", value: series.name },
          ...(series.n && { n: { type: "literal", value: series.n } }),
        };
        return Response.json({
          head: { vars: ["name", "n"] },
          results: { bindings: part ? [part] : [] },
        });
      }
      if (url.host !== "openlibrary.org") return Response.json({});
      if (url.pathname.startsWith("/works/"))
        return Response.json({ description: { value: " A summer in a cherry orchard. " } });
      const q = url.searchParams.get("q") ?? "";
      const found = q.startsWith("key:")
        ? docs.filter((d) => `key:${d.key}` === q)
        : q.startsWith("isbn:")
          ? docs.filter((d) => d.isbn?.includes(q.slice(5)))
          : docs;
      return Response.json({ docs: found.map((doc) => ({ ...doc, isbn: undefined })) });
    }),
  );
  return asked;
}
