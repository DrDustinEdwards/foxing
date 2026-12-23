import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import type { ButtonHTMLAttributes } from "react";
import { must } from "~/lib/read-form";

/** A button that takes something of the reader's away, and asks first. `remove` answers nothing when the write was refused. */
export function RemoveButton({
  title,
  body = "This cannot be undone.",
  remove,
  children = "Remove",
  ...button
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title" | "onClick"> & {
  title: string;
  body?: string;
  remove: () => Promise<unknown>;
}) {
  const asking = useConfirmAction<true>();
  return (
    <>
      <button type="button" {...button} onClick={(e) => asking.ask(true, e.currentTarget)}>
        {children}
      </button>
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      <ConfirmDialog
        open={asking.subject !== null}
        title={title}
        body={[body]}
        action="Remove"
        cancelLabel="Keep it"
        perform={async () => must(await remove())}
        {...asking.props}
      />
    </>
  );
}
