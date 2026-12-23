// Preview then perform for admin role changes: the first request changes nothing and returns who gains or loses what plus a single-use token, which is sent only when the operator confirms.
import { useState } from "react";
import { formatDate } from "capsomer/behavior/time";
import { ConfirmDialog } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { OFFLINE_MESSAGE } from "@foxing/client";
import { AdminButton, adminFetch, messageFrom } from "./admin-form";

type RoleValue = boolean | string;

type RolePreview = {
  target: { id: string; username: string; displayName: string | null };
  kind: "tier" | "suspend";
  from: RoleValue;
  to: RoleValue;
  summary: string;
};

type PreviewResponse = { preview: RolePreview; confirm: { token: string; expiresAt: string } };

type Open = {
  path: string;
  body: Record<string, unknown>;
  label: string;
  preview: RolePreview;
  token: string;
  expiresAt: string;
};

const VALUE_LABELS: Record<RolePreview["kind"], (v: RoleValue) => string> = {
  tier: (v) => (v === "plus" ? "Plus" : "Free"),
  suspend: (v) => (v ? "Suspended" : "Active"),
};

export function useRoleChange(opts: { onDone: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);

  async function request(path: string, body: Record<string, unknown>, label: string) {
    setPending(true);
    setError(null);
    const result = await adminFetch(path, { body }).catch(() => null);
    setPending(false);
    if (!result) return setError(OFFLINE_MESSAGE);
    const { preview, confirm } = (result.body ?? {}) as Partial<PreviewResponse>;
    if (!result.ok || !preview || !confirm)
      return setError(messageFrom(result, "Could not preview the change"));
    setOpen({ path, body, label, preview, token: confirm.token, expiresAt: confirm.expiresAt });
  }

  const dialog = open ? (
    <RoleChangeDialog
      change={open}
      onCancel={() => setOpen(null)}
      onDone={() => {
        setOpen(null);
        opts.onDone();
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
  suspend: ReturnType<typeof useRoleChange>;
}) {
  const label = user.isSuspended ? "Unsuspend" : "Suspend";
  return (
    <AdminButton
      variant={user.isSuspended ? "default" : "danger"}
      pending={suspend.pending}
      onClick={() =>
        void suspend.request(`/users/${user.id}/suspend`, { suspended: !user.isSuspended }, label)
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
}

/** Every admin delete: asked in a dialog first. */
export function DeleteButton({
  path,
  name,
  body = "This cannot be undone.",
  typeToConfirm,
  onDone,
}: {
  path: string;
  name: string;
  body?: string;
  typeToConfirm?: string;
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
        body={[body]}
        action="Delete"
        typeToConfirm={typeToConfirm}
        perform={() => perform(path, { method: "DELETE" }, "Could not delete")}
        onClose={(performed) => {
          setAsking(false);
          if (performed) onDone();
        }}
      />
    </>
  );
}

function RoleChangeDialog({
  change,
  onCancel,
  onDone,
}: {
  change: Open;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { preview } = change;
  const label = VALUE_LABELS[preview.kind];
  const who = `@${preview.target.username}${preview.target.displayName ? ` (${preview.target.displayName})` : ""}`;

  return (
    <>
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      <ConfirmDialog
        open
        title={`${change.label}?`}
        lead={`${preview.summary} Nothing has changed yet. This confirmation works once, until ${formatDate(change.expiresAt, { style: "time", zone: "viewer" })}. The change is recorded in the audit log under your account.`}
        body={[`Who: ${who}`, `Now: ${label(preview.from)}`, `After: ${label(preview.to)}`]}
        action={change.label}
        perform={() =>
          perform(
            change.path,
            { body: { ...change.body, confirm: change.token } },
            "Could not apply the change",
          )
        }
        onClose={(performed) => (performed ? onDone() : onCancel())}
      />
    </>
  );
}
