import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import type { ButtonHTMLAttributes } from "react";
import { must } from "~/lib/read-form";

/**
 * A button that takes something of the reader's away, or cannot be undone, and asks first. `remove` answers nothing when
 * the write was refused.
 */
export function RemoveButton({
  title,
  body = "This cannot be undone.",
  action = "Remove",
  remove,
  children = action,
  ...button
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title" | "onClick"> & {
  title: string;
  body?: string;
  /** The word on the dialog's own button. */
  action?: string;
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
        action={action}
        cancelLabel="Keep it"
        perform={async () => must(await remove())}
        {...asking.props}
      />
    </>
  );
}
