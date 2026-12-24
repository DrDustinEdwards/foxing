import type { Bar } from "~/lib/tonight";

/** Each chapter's bar as a step from 3 to 10 (styles/blocks.css), the longest 10 and one of unknown length in the middle. */
export function barSteps(chapters: readonly Bar[]) {
  const longest = Math.max(1, ...chapters.map((c) => c.minutes ?? 1));
  return chapters.map((c) => Math.round(3 + 7 * ((c.minutes ?? longest / 2) / longest)));
}

/**
 * A book as one bar a chapter, each as tall as the chapter is long: read ones dark, tonight's fox, the rest quiet. The
 * picture says no more than its label, so it is one image to a screen reader.
 */
export function ChapterBars({
  chapters,
  read,
  current = [],
  label,
}: {
  chapters: readonly Bar[];
  /** Ids of the chapters read, or how many from the start. */
  read: ReadonlySet<string> | number;
  /** Indexes drawn in fox. */
  current?: readonly number[];
  label: string;
}) {
  const steps = barSteps(chapters);
  return (
    <div className="fx-bars" role="img" aria-label={label}>
      {chapters.map((c, i) => (
        <i
          key={c.id}
          data-state={
            current.includes(i)
              ? "now"
              : (typeof read === "number" ? i < read : read.has(c.id))
                ? "read"
                : undefined
          }
          // A step, not a style attribute: the site's policy allows none.
          data-h={steps[i]}
        />
      ))}
    </div>
  );
}
