import { setStaticHtml } from "capsomer/behavior/trusted-html";
import { useCallback, useEffect, useState, type RefObject } from "react";
import "~/styles/prose.css";

const BLOCK = "p";

/** The top-level child of `box` that holds the caret, or null when the caret is elsewhere. */
function caretBlock(box: HTMLElement): ChildNode | null {
  const at = box.ownerDocument.getSelection()?.anchorNode ?? null;
  if (!at || at === box || !box.contains(at)) return null;
  let node: Node = at;
  while (node.parentNode !== box) node = node.parentNode!;
  return node as ChildNode;
}

function emptyParagraph(box: HTMLElement) {
  const p = box.ownerDocument.createElement(BLOCK);
  p.appendChild(box.ownerDocument.createElement("br"));
  return p;
}

function caretInto(node: Node) {
  node.ownerDocument?.getSelection()?.collapse(node, 0);
}

/** An empty box gets a paragraph to type into, so the first line is a paragraph like the rest. */
function seed(box: HTMLElement) {
  if (box.firstChild) return;
  const p = emptyParagraph(box);
  box.appendChild(p);
  if (box.ownerDocument.activeElement === box) caretInto(p);
}

function sceneBreak(box: HTMLElement) {
  box.focus();
  const after = caretBlock(box) ?? box.lastChild;
  const p = emptyParagraph(box);
  const rule = box.ownerDocument.createElement("hr");
  const next = after?.nextSibling ?? null;
  box.insertBefore(rule, next);
  box.insertBefore(p, next);
  caretInto(p);
}

/**
 * What the writer typed, or null when a reader would see nothing. The browser writes a no-break space where a space meets a
 * tag or another space; those go back to plain spaces, and one set between two words is kept.
 */
export function chapterTextHtml(box: HTMLElement): string | null {
  if (box.innerText.trim() === "" && !box.querySelector("img, hr, table")) return null;
  return box.innerHTML.replace(/(?<=[>\s])&nbsp;|&nbsp;(?=[<\s])/g, " ");
}

/**
 * A chapter's text as a writer sees it: paragraphs, bold, italics and scene breaks, never tags. `html` is the chapter as our
 * own cleaner stored it; it fills the box once, and from then on the box is the browser's, so typing keeps its caret. A paste
 * keeps its formatting: the server cleans it on save. The caller reads it with `chapterTextHtml`.
 */
export function ChapterText({
  box,
  labelId,
  html,
}: {
  box: RefObject<HTMLDivElement | null>;
  labelId: string;
  html: string;
}) {
  useEffect(() => {
    if (box.current && html) setStaticHtml(box.current, html);
    // oxlint-disable-next-line react/exhaustive-deps -- once: the caller mounts this anew for another chapter or version
  }, []);

  // Whether the words under the caret are bold or italic, for the two buttons to say.
  const [bold, setBold] = useState(false);
  const [italic, setItalic] = useState(false);
  const readState = useCallback(() => {
    const doc = box.current?.ownerDocument;
    if (!doc || !box.current?.contains(doc.getSelection()?.anchorNode ?? null)) return;
    setBold(doc.queryCommandState("bold"));
    setItalic(doc.queryCommandState("italic"));
  }, [box]);
  useEffect(() => {
    document.addEventListener("selectionchange", readState);
    return () => document.removeEventListener("selectionchange", readState);
  }, [readState]);

  const format = (command: "bold" | "italic") => {
    box.current?.focus();
    box.current?.ownerDocument.execCommand(command);
    readState();
  };
  // Keeps the selection in the box when the pointer presses a button.
  const keep = (e: React.MouseEvent) => e.preventDefault();

  return (
    <>
      <div className="cap-cluster" data-gap="2" role="group" aria-label="Formatting">
        <button
          type="button"
          className="cap-btn"
          data-size="sm"
          aria-pressed={bold}
          onMouseDown={keep}
          onClick={() => format("bold")}
        >
          Bold
        </button>
        <button
          type="button"
          className="cap-btn"
          data-size="sm"
          aria-pressed={italic}
          onMouseDown={keep}
          onClick={() => format("italic")}
        >
          Italic
        </button>
        <button
          type="button"
          className="cap-btn"
          data-size="sm"
          onMouseDown={keep}
          onClick={() => box.current && sceneBreak(box.current)}
        >
          Scene break
        </button>
      </div>
      <div
        ref={box}
        className="cap-input article-prose fx-chapter-text"
        role="textbox"
        aria-multiline
        aria-labelledby={labelId}
        tabIndex={0}
        contentEditable
        suppressContentEditableWarning
        spellCheck
        onFocus={(e) => {
          e.currentTarget.ownerDocument.execCommand("defaultParagraphSeparator", false, BLOCK);
          seed(e.currentTarget);
        }}
        onInput={(e) => seed(e.currentTarget)}
      />
    </>
  );
}
