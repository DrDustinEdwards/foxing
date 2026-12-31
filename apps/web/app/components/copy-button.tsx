import { useHydrated } from "capsomer/react/hooks";

/** Copies a link the page shows whole. `onSaid` takes what happened, for the caller's status line. */
export function CopyButton({ text, onSaid }: { text: string; onSaid: (said: string) => void }) {
  return (
    <button
      type="button"
      className="cap-btn"
      disabled={!useHydrated()}
      onClick={() =>
        // Wrapped, so a browser with no clipboard says so too.
        void (async () => navigator.clipboard.writeText(text))().then(
          () => onSaid("Copied."),
          () => onSaid("Your browser did not allow the copy: select the link and copy it."),
        )
      }
    >
      Copy
    </button>
  );
}
