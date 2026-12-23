// Browse facets. Only facets backed by real catalog data are surfaced; mood/difficulty/language are wired but stay empty until
// enrichment populates them. Era and length are derived buckets; genre is one of GENRES, read from the subjects json (toGenres).
import { GENRES } from "@foxing/types";
import { sql } from "drizzle-orm";
import type { Db } from "../../db";
import { ERA_BUCKETS, LENGTH_BUCKETS, type Bucket } from "../../catalog-buckets";
import { cachedRead } from "../../kv-cache";

export { ERA_BUCKETS, LENGTH_BUCKETS, type Bucket } from "../../catalog-buckets";

export function resolveEra(slug?: string | null): Bucket | undefined {
  return slug ? ERA_BUCKETS.find((b) => b.slug === slug) : undefined;
}

export function resolveLength(slug?: string | null): Bucket | undefined {
  return slug ? LENGTH_BUCKETS.find((b) => b.slug === slug) : undefined;
}

export { GENRES } from "@foxing/types";

export type GenreSlug = (typeof GENRES)[number]["slug"];
export const GENRE_SLUGS = GENRES.map((g) => g.slug) as [GenreSlug, ...GenreSlug[]];

// Library of Congress form headings and subdivisions that name a genre, tested on the lowercased heading.
// A heading that names only a character, place or topic ("Monsters -- Fiction") maps to nothing.
const HEADING_GENRES: Array<[RegExp, GenreSlug]> = [
  [/juvenile (fiction|literature)|children's (stories|literature|poetry)/, "children"],
  [/^science fiction/, "science-fiction"],
  [/^(horror tales|gothic fiction)/, "horror"],
  [/^(detective and mystery stories|mystery fiction)/, "mystery"],
  [/^(adventure stories|sea stories)/, "adventure"],
  [/^(fantasy (fiction|literature)|fairy tales)/, "fantasy"],
  [/^(love stories|romance fiction)/, "romance"],
  [/^historical fiction/, "historical-fiction"],
  [/^(humorous stories|wit and humor)|-- humor$/, "humor"],
  [/^short stories/, "short-stories"],
  [/^(poetry|poems)|-- poetry$/, "poetry"],
  [/^(drama|tragedies|comedies)|-- drama$/, "drama"],
  [/^(biography|autobiographies)|-- biography$/, "biography"],
  [/^philosophy/, "philosophy"],
];

export function toGenres(subjects: readonly string[] | null | undefined): GenreSlug[] {
  const out = new Set<GenreSlug>();
  for (const subject of subjects ?? []) {
    const s = subject.trim().toLowerCase();
    const slug = GENRE_SLUGS.find((g) => g === s) ?? HEADING_GENRES.find(([re]) => re.test(s))?.[1];
    if (slug) out.add(slug);
  }
  return [...out];
}

export function genreLabel(slug: string): string {
  return GENRES.find((g) => g.slug === slug)?.label ?? slug;
}

export type GenreFacet = { subject: GenreSlug; label: string; count: number };

export function getGenreFacets(db: Db, limit = 32): Promise<GenreFacet[]> {
  // Counts every catalog book's subjects, called by most catalog pages: ten minutes stale is invisible.
  return cachedRead(db, `catalog:genre-facets:v2:${limit}`, 600, () => readGenreFacets(db, limit));
}

async function readGenreFacets(db: Db, limit: number): Promise<GenreFacet[]> {
  const rows = await db.all<{ subject: GenreSlug; count: number }>(sql`
    SELECT bs.subject AS subject, COUNT(*) AS count
    FROM book_subjects bs
    JOIN books ON books.id = bs.book_id
    WHERE books.source_type = 'catalog'
      AND bs.subject IN (${sql.join(
        GENRE_SLUGS.map((g) => sql`${g}`),
        sql`, `,
      )})
    GROUP BY bs.subject
    ORDER BY count DESC, subject ASC
    LIMIT ${limit}
  `);
  return rows.map((r) => ({
    subject: r.subject,
    label: genreLabel(r.subject),
    count: Number(r.count),
  }));
}
