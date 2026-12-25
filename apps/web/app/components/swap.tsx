import { type HTMLAttributes, useEffect, useRef } from "react";

const CONTROLS =
  ":is(input:not([type=hidden]), textarea, select, button, a[href], [tabindex]):not(:disabled)";

const lost = () => !document.activeElement || document.activeElement === document.body;

/**
 * Wraps a place where a pressed control is replaced by what it opened, and back. When `step` changes and takes away the
 * control that had focus, focus moves to the first control here (waiting for one that is still loading), or to the page's
 * main part when nothing is left here. So a keyboard or a screen reader stays in place and hears what opened. Focus that
 * was never here, or that the reader has since put elsewhere, is left alone.
 */
export function Swap({
  step,
  as: As = "div",
  // A plain wrapper lays its children out as its parent's.
  className = As === "div" ? "fx-swap" : undefined,
  ...rest
}: HTMLAttributes<HTMLElement> & { step: unknown; as?: "div" | "li" }) {
  const ref = useRef<HTMLDivElement & HTMLLIElement>(null);
  const was = useRef(step);
  const had = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (was.current === step || !el) return;
    was.current = step;
    if (!had.current || !lost()) return;
    if (!el.hasChildNodes()) {
      document.getElementById("main")?.focus();
      return;
    }
    const take = () => {
      if (!lost()) return true;
      const first = el.querySelector<HTMLElement>(CONTROLS);
      first?.focus();
      return !!first;
    };
    if (take()) return;
    const seen = new MutationObserver(() => take() && seen.disconnect());
    seen.observe(el, { childList: true, subtree: true });
    return () => seen.disconnect();
  }, [step]);
  return (
    <As
      ref={ref}
      className={className}
      onFocus={() => {
        had.current = true;
      }}
      // Focus that left for another control is gone; focus that went nowhere may be a control this took away.
      onBlur={(e) => {
        if (e.relatedTarget) had.current = e.currentTarget.contains(e.relatedTarget);
      }}
      {...rest}
    />
  );
}
