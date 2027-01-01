import { useEffect, useRef } from "react";
import start from "~/islands/copy-line";

/** A line to paste somewhere else, whole, with its Copy button. islands/copy-line.ts wires it, from /site.js or from React. */
export function CopyLine({ text, label }: { text: string; label: string }) {
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (line.current) start(line.current);
  }, []);
  return (
    <div ref={line} className="cap-stack" data-gap="3" data-island="copy-line">
      <code className="cap-input fx-select-all">{text}</code>
      <div className="cap-cluster" data-gap="3">
        <button type="button" className="cap-btn" aria-label={label} hidden>
          Copy
        </button>
        <span role="status" className="fx-ui-muted" />
      </div>
    </div>
  );
}
