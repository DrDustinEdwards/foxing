import { type ReactNode, useRef } from "react";

/** Opens the file picker. A real button, so the keyboard reaches it; the same file can be chosen twice in a row. */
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
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) onFile(file);
        }}
      />
    </>
  );
}
