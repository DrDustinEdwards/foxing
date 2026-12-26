import { useEffect, useState } from "react";
import { TAG_SITES } from "./site";

/** Whether the reader has turned tags on, kept in step with Chrome's own record. */
function useTagsOn(): boolean | null {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    const read = async () => setOn(await chrome.permissions.contains({ origins: TAG_SITES }));
    void read();
    const changed = () => void read();
    chrome.permissions.onAdded.addListener(changed);
    chrome.permissions.onRemoved.addListener(changed);
    return () => {
      chrome.permissions.onAdded.removeListener(changed);
      chrome.permissions.onRemoved.removeListener(changed);
    };
  }, []);
  return on;
}

/**
 * Turns the tag on store pages on or off. Chrome asks the reader itself before the extension may read those three stores, and
 * the worker puts the page script there once they agree.
 */
export function TagsSwitch() {
  const on = useTagsOn();
  if (on === null) return null;
  return on ? (
    <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
      Book tags are on for Amazon, Goodreads, and Bookshop.{" "}
      <button
        type="button"
        className="fx-text-btn"
        onClick={() => void chrome.permissions.remove({ origins: TAG_SITES })}
      >
        Turn them off
      </button>
    </p>
  ) : (
    <div className="cap-stack" data-gap="2" data-align="start">
      <button
        type="button"
        className="cap-btn"
        // Asked for in the click itself: Chrome grants it only then.
        onClick={() => void chrome.permissions.request({ origins: TAG_SITES })}
      >
        Turn on book tags
      </button>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        On Amazon, Goodreads, and Bookshop, a small tag shows when a book is free to read on Foxing,
        a celebrity book club pick, or an award winner. Pages are checked on this computer.
      </p>
    </div>
  );
}
