import { type ReactNode, useEffect, useRef } from "react";

const CONTROLS =
  ":is(input:not([type=hidden]), textarea, select, button, a[href], [tabindex]):not(:disabled)";

/**
 * Wraps a place where a pressed control is replaced by what it opened, and back. When `step` changes and the control that
 * had focus is gone, focus moves to the first control here, so a keyboard or a screen reader stays in place and hears
 * what opened. Focus the reader has since put elsewhere is left alone.
 */
export function Swap({ step, children }: { step: unknown; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const was = useRef(step);
  useEffect(() => {
    if (was.current === step) return;
    was.current = step;
    const at = document.activeElement;
    if (!at || at === document.body) ref.current?.querySelector<HTMLElement>(CONTROLS)?.focus();
  }, [step]);
  return (
    <div ref={ref} className="fx-swap">
      {children}
    </div>
  );
}
