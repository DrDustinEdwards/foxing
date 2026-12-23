import { allMyNotes, createDb, type HighlightColor } from "@foxing/core";
import { type ReactNode, useState } from "react";
import { NotesPage } from "~/components/annotations-by-book";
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
  return { notes: await allMyNotes(createDb(env.DB), user.id, ["highlight"]) };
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
  const { notes } = loaderData;
  const [color, setColor] = useState("all");
  const colors = [...new Set(notes.flatMap((h) => h.color?.toLowerCase() ?? []))];

  return (
    <NotesPage
      title="Highlights"
      none="No highlights yet."
      search="Search passages"
      notes={notes}
      only={(h) => color === "all" || h.color?.toLowerCase() === color}
      renderItem={(h) => (
        <>
          <div className="items-start fx-highlights-row">
            <span className="fx-highlights-dot">
              <ColorDot color={h.color} />
            </span>
            <blockquote className="italic fx-highlights-quote">{h.quote}</blockquote>
          </div>
          {h.chapterTitle ? <p className="fx-highlights-text">{h.chapterTitle}</p> : null}
        </>
      )}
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
    </NotesPage>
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
