import type { ComponentProps } from "react";
import { pickEarMove } from "~/lib/ear-move";

/**
 * Foxing's wordmark: the design system's own drawing (public/brand), never typed. On the page's ground it follows the
 * theme; `white` is the one for the fox field. With no `label` it is decoration beside a link that already names it;
 * only the drawing the theme shows is read. Any other attribute goes to the drawing, for how it loads where it stands.
 */
export function Wordmark({
  tone = "ground",
  label = "",
  live = false,
  ...loading
}: {
  tone?: "ground" | "white";
  label?: string;
  /** The header's mark: the same drawing by reference, so its ears can answer the pointer. */
  live?: boolean;
} & Pick<ComponentProps<"img">, "fetchPriority" | "loading" | "decoding">) {
  const img = (file: string, only?: "light" | "dark") => (
    <img
      src={`/brand/wordmark-${file}.svg`}
      alt={label}
      width={680}
      height={242}
      data-theme-only={only}
      {...loading}
    />
  );
  if (live)
    return (
      <svg
        className="fx-wordmark fx-wordmark-live"
        viewBox="0 0 680 242"
        aria-hidden="true"
        // A hydrating page wires the pointer here; islands/header.ts does it on the others.
        onPointerEnter={(event) => pickEarMove(event.currentTarget)}
      >
        <use href="/brand/wordmark-live.svg#mark" />
      </svg>
    );
  return (
    <span className="fx-wordmark">
      {tone === "white" ? (
        img("white")
      ) : (
        <>
          {img("primary", "light")}
          {img("dark", "dark")}
        </>
      )}
    </span>
  );
}
