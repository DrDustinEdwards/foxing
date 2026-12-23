import { createDb, myNotes, type HighlightColor } from "@foxing/core";
import type { ReactNode } from "react";
import { useState } from "react";
import {
  AnnotationFilters,
  BookGroups,
  bookKey,
  bookOptions,
} from "~/components/annotations-by-book";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState, PageHeader } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/highlights";
import { tintFor } from "~/lib/reader/locator";
import { noindexPageMeta } from "~/lib/seo";

export function meta() {
  return noindexPageMeta("Highlights | Foxing");
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user } = await requireProfile(env, request);
  const db = createDb(env.DB);
  // The list is searched and filtered in the browser, so it comes whole: the newest 500.
  const { notes } = await myNotes(db, user.id, { types: ["highlight"], limit: 500 });
  return { highlights: notes };
}

// The dot is the reader's own tint for the saved color (the same palette the reader paints with); a name it does not know
// falls back to a neutral border token.
function ColorDot({ color }: { color: string | null }) {
  const hex = color ? tintFor(color as HighlightColor, "light") : undefined;
  if (!hex) {
    return <span aria-hidden="true" className="cap-keep fx-highlights-label" />;
  }
  return (
    <span
      aria-hidden="true"
      className="cap-keep fx-highlights-label-2"
      style={{ backgroundColor: hex }}
    />
  );
}

export default function Highlights({ loaderData }: Route.ComponentProps) {
  const { highlights } = loaderData;
  const [query, setQuery] = useState("");
  const [book, setBook] = useState("all");
  const [color, setColor] = useState("all");

  const colors: string[] = [];
  const seenColors = new Set<string>();
  for (const h of highlights) {
    const c = h.color?.toLowerCase();
    if (c && !seenColors.has(c)) {
      seenColors.add(c);
      colors.push(c);
    }
  }

  const q = query.trim().toLowerCase();
  const filtered = highlights.filter((h) => {
    if (color !== "all" && (h.color?.toLowerCase() ?? "") !== color) return false;
    if (book !== "all" && bookKey(h) !== book) return false;
    if (q) {
      const hay =
        `${h.quote ?? ""} ${h.book?.title ?? ""} ${h.sourceTitle ?? ""} ${h.book?.author ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <PageShell>
      <Container>
        <PageHeader title="Highlights" />
        {highlights.length === 0 ? (
          <EmptyState title="No highlights yet." />
        ) : (
          <div className="cap-stack" data-gap="6">
            <AnnotationFilters
              query={query}
              onQuery={setQuery}
              placeholder="Search passages"
              label="Search highlights"
              inputClassName="fx-highlights-input"
              books={bookOptions(highlights)}
              book={book}
              onBook={setBook}
              shown={filtered.length}
              total={highlights.length}
            >
              {colors.length > 1 ? (
                <div className="cap-cluster" data-gap="3">
                  <ColorChip active={color === "all"} onClick={() => setColor("all")} color={null}>
                    All colors
                  </ColorChip>
                  {colors.map((c) => (
                    <ColorChip key={c} active={color === c} onClick={() => setColor(c)} color={c}>
                      {c}
                    </ColorChip>
                  ))}
                </div>
              ) : null}
            </AnnotationFilters>
            <BookGroups
              items={filtered}
              empty="No highlights match those filters."
              renderItem={(h) => (
                <>
                  <div className="items-start fx-highlights-row">
                    <span className="fx-highlights-dot">
                      <ColorDot color={h.color} />
                    </span>
                    <blockquote className="italic fx-highlights-quote">{h.quote}</blockquote>
                  </div>
                  {h.chapterTitle ? (
                    <p className="fx-small-dim fx-highlights-text">{h.chapterTitle}</p>
                  ) : null}
                </>
              )}
            />
          </div>
        )}
      </Container>
    </PageShell>
  );
}

function ColorChip({
  active,
  onClick,
  color,
  children,
}: {
  active: boolean;
  onClick: () => void;
  color: string | null;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="cap-chip fx-highlights-chip"
    >
      {color ? <ColorDot color={color} /> : null}
      {children}
    </button>
  );
}

export const handle = { hydrate: true };
