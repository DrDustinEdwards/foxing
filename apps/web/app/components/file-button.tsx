import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { FormError } from "~/components/ui";

/**
 * Takes a file: from the picker, or dropped anywhere on the page. A real button, so the keyboard reaches it; the same file can be
 * chosen twice in a row.
 */
export function FileButton({
  accept,
  pending,
  onFile,
  children,
}: {
  accept: string;
  pending: boolean;
  onFile: (file: File) => void;
  children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [several, setSeveral] = useState(false);
  const take = (files: FileList | null) => {
    if (pending || !files?.[0]) return;
    setSeveral(files.length > 1);
    if (files.length === 1) onFile(files[0]);
  };
  const dropped = useEffectEvent(take);
  useEffect(() => {
    const drag = (e: DragEvent) => {
      // Text and links dragged about the page are the browser's own.
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      setOver(e.type === "dragover");
      if (e.type === "drop") dropped(e.dataTransfer.files);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setOver(false);
    };
    window.addEventListener("dragover", drag);
    window.addEventListener("drop", drag);
    window.addEventListener("dragleave", leave);
    return () => {
      window.removeEventListener("dragover", drag);
      window.removeEventListener("drop", drag);
      window.removeEventListener("dragleave", leave);
    };
  }, []);
  return (
    <>
      <button
        type="button"
        className="cap-btn"
        disabled={pending}
        onClick={() => input.current?.click()}
      >
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          take(e.currentTarget.files);
          e.currentTarget.value = "";
        }}
      />
      {over && !pending ? (
        <div className="fx-drop" aria-hidden="true">
          Drop the file to add it
        </div>
      ) : null}
      <FormError error={several ? "Drop one file at a time." : null} />
    </>
  );
}
