// This hits every active reader, so the form requires a typed confirm before it fires.
import { plural } from "@drdustinedwards/site-helpers/text";
import { useState } from "react";
import { AdminCard, AdminShell } from "~/components/admin/admin-shell";
import {
  AdminButton,
  adminInputClass,
  useAdminAction,
  AdminField,
} from "~/components/admin/admin-form";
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

const CONFIRM_WORD = "BROADCAST";

export default function AdminNotifications() {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [confirm, setConfirm] = useState("");
  const [sent, setSent] = useState<number | null>(null);
  const { pending, error, setError, run } = useAdminAction();

  async function send() {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError("Give the broadcast a title.");
      return;
    }
    if (confirm.trim().toUpperCase() !== CONFIRM_WORD) {
      setError(`Type ${CONFIRM_WORD} to confirm you want to notify every reader.`);
      return;
    }
    setSent(null);
    const result = await run(
      "/notifications/broadcast",
      { body: { title: cleanTitle, body: body.trim() || undefined } },
      "Could not send the broadcast",
    );
    if (result) {
      const recipients = (result.body as { recipients?: number } | null)?.recipients ?? 0;
      setSent(recipients);
      setTitle("");
      setBody("");
      setConfirm("");
    }
  }

  return (
    <AdminShell title="Notifications">
      <AdminCard title="Broadcast">
        <div className="cap-stack">
          <p className="fx-ui-muted fx-admin-notifications-text">
            This sends one in-app notification to every active reader. It cannot be recalled. Check
            the text, then type {CONFIRM_WORD} to send.
          </p>
          <AdminField label="Title" value={title} onChange={setTitle} maxLength={200} />
          <AdminField
            label="Body (optional)"
            value={body}
            onChange={setBody}
            rows={3}
            maxLength={2000}
          />
          <label className="cap-field">
            <span className="fx-label">Type {CONFIRM_WORD} to confirm</span>
            <input
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={adminInputClass}
            />
          </label>
          <AdminButton variant="primary" pending={pending} onClick={() => void send()}>
            {pending ? "Sending..." : "Send broadcast"}
          </AdminButton>
          {sent !== null ? (
            <p className="fx-ui fx-admin-notifications-text-2" role="status">
              Sent to {plural(sent, "reader")}.
            </p>
          ) : null}
          <FormError error={error} />
        </div>
      </AdminCard>
    </AdminShell>
  );
}

export const handle = { hydrate: true };
