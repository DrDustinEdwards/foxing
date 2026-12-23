// This hits every active reader, so it is previewed and the dialog asks for a typed word before it fires.
import { plural } from "@drdustinedwards/site-helpers/text";
import { useState } from "react";
import { AdminCard, AdminShell } from "~/components/admin/admin-shell";
import { AdminButton, AdminField } from "~/components/admin/admin-form";
import { useAdminChange } from "~/components/admin/confirm-change";
import { FormError } from "~/components/ui";
import { requireAdmin } from "~/lib/admin.server";
import type { Route } from "./+types/admin-notifications";
import { noindexPageMeta } from "~/lib/seo";
import "~/styles/admin.css";

export async function loader({ context, request }: Route.LoaderArgs) {
  await requireAdmin(context, request);
  return {};
}

export function meta() {
  return noindexPageMeta("Admin · Notifications | Foxing");
}

export default function AdminNotifications() {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sent, setSent] = useState<number | null>(null);
  const send = useAdminChange({
    onDone(answer) {
      setSent((answer as { recipients: number }).recipients);
      setTitle("");
      setBody("");
    },
  });

  return (
    <AdminShell title="Notifications">
      <AdminCard title="Broadcast">
        <div className="cap-stack">
          <p className="fx-ui-muted fx-admin-notifications-text">
            This sends one in-app notification to every active reader. It cannot be recalled.
          </p>
          <AdminField label="Title" value={title} onChange={setTitle} maxLength={200} />
          <AdminField
            label="Body (optional)"
            value={body}
            onChange={setBody}
            rows={3}
            maxLength={2000}
          />
          <AdminButton
            variant="primary"
            pending={send.pending}
            disabled={title.trim() === ""}
            onClick={() => {
              setSent(null);
              void send.request({
                path: "/notifications/broadcast",
                body: { title: title.trim(), body: body.trim() || undefined },
                label: "Send broadcast",
                typeToConfirm: "BROADCAST",
              });
            }}
          >
            Send broadcast
          </AdminButton>
          {sent !== null ? (
            <p className="fx-ui fx-admin-notifications-text-2" role="status">
              Sent to {plural(sent, "reader")}.
            </p>
          ) : null}
          <FormError error={send.error} />
          {send.dialog}
        </div>
      </AdminCard>
    </AdminShell>
  );
}

export const handle = { hydrate: true };
