// Preview then perform (packages/api admin-shared.ts): the first request changes nothing and returns what would happen plus a single-use token, which is sent only when the operator confirms.
import { useRef, useState } from "react";
import { formatDate } from "capsomer/behavior/time";
import { ConfirmDialog } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { OFFLINE_MESSAGE } from "@foxing/client";
import { AdminButton, adminFetch, messageFrom } from "./admin-form";

type RoleValue = boolean | string;

type Preview = {
  target: { id: string; username?: string; displayName?: string | null };
  kind: string;
  from: RoleValue;
  to: RoleValue;
  summary: string;
};

type PreviewResponse = { preview: Preview; confirm: { token: string; expiresAt: string } };

type Change = {
  path: string;
  method?: string;
  body?: Record<string, unknown>;
  label: string;
  typeToConfirm?: string;
};

type Open = Change & {
  preview: Preview;
  token: string;
  expiresAt: string;
};

/** The kinds that move a reader from one value to another; the rest say all in their summary. */
const VALUE_LABELS: Record<string, (v: RoleValue) => string> = {
  tier: (v) => (v === "plus" ? "Plus" : "Free"),
  suspend: (v) => (v ? "Suspended" : "Active"),
};

export function useAdminChange(opts: { onDone: (answer: unknown) => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);

  async function request(change: Change) {
    setPending(true);
    setError(null);
    const result = await adminFetch(change.path, change).catch(() => null);
    setPending(false);
    if (!result) return setError(OFFLINE_MESSAGE);
    const { preview, confirm } = (result.body ?? {}) as Partial<PreviewResponse>;
    if (!result.ok || !preview || !confirm)
      return setError(messageFrom(result, "Could not preview the change"));
    setOpen({ ...change, preview, token: confirm.token, expiresAt: confirm.expiresAt });
  }

  const dialog = open ? (
    <ChangeDialog
      change={open}
      onCancel={() => setOpen(null)}
      onDone={(answer) => {
        setOpen(null);
        opts.onDone(answer);
      }}
    />
  ) : null;

  return { pending, error, request, dialog };
}

export function SuspendButton({
  user,
  suspend,
}: {
  user: { id: string; isSuspended: boolean };
  suspend: ReturnType<typeof useAdminChange>;
}) {
  const label = user.isSuspended ? "Unsuspend" : "Suspend";
  return (
    <AdminButton
      variant={user.isSuspended ? "default" : "danger"}
      pending={suspend.pending}
      onClick={() =>
        void suspend.request({
          path: `/users/${user.id}/suspend`,
          body: { suspended: !user.isSuspended },
          label,
        })
      }
    >
      {label}
    </AdminButton>
  );
}

/** Sends what a dialog confirmed; the dialog shows what this throws. */
async function perform(path: string, init: Parameters<typeof adminFetch>[1], fallback: string) {
  const result = await adminFetch(path, init).catch(() => {
    throw new Error(OFFLINE_MESSAGE);
  });
  if (!result.ok) throw new Error(messageFrom(result, fallback));
  return result.body;
}

/** Deletes a row an admin made, asked in a dialog first. */
export function DeleteButton({
  path,
  name,
  onDone,
}: {
  path: string;
  name: string;
  onDone: () => void;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <AdminButton variant="danger" onClick={() => setAsking(true)}>
        Delete
      </AdminButton>
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      <ConfirmDialog
        open={asking}
        title={`Delete ${name}?`}
        body={["This cannot be undone."]}
        action="Delete"
        perform={async () => {
          await perform(path, { method: "DELETE" }, "Could not delete");
        }}
        onClose={(performed) => {
          setAsking(false);
          if (performed) onDone();
        }}
      />
    </>
  );
}

function ChangeDialog({
  change,
  onCancel,
  onDone,
}: {
  change: Open;
  onCancel: () => void;
  onDone: (answer: unknown) => void;
}) {
  const answer = useRef<unknown>(null);
  const { preview } = change;
  const { username, displayName } = preview.target;
  const label = VALUE_LABELS[preview.kind];
  const lines = [
    username && `Who: @${username}${displayName ? ` (${displayName})` : ""}`,
    label && `Now: ${label(preview.from)}`,
    label && `After: ${label(preview.to)}`,
  ].filter((line) => line !== undefined);

  return (
    <>
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      <ConfirmDialog
        open
        title={`${change.label}?`}
        lead={`${preview.summary} Nothing has changed yet. This confirmation works once, until ${formatDate(change.expiresAt, { style: "time", zone: "viewer" })}. The change is recorded in the audit log under your account.`}
        body={lines}
        action={change.label}
        typeToConfirm={change.typeToConfirm}
        perform={async () => {
          answer.current = await perform(
            change.path,
            { method: change.method, body: { ...change.body, confirm: change.token } },
            "Could not apply the change",
          );
        }}
        onClose={(performed) => (performed ? onDone(answer.current) : onCancel())}
      />
    </>
  );
}
