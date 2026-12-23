import { NativeSelect } from "capsomer/react/select-native";
import { adminRepo } from "@foxing/core";
import { useState } from "react";
import { useRevalidator } from "react-router";
import { AdminCard, AdminShell } from "~/components/admin/admin-shell";
import {
  AdminButton,
  useAdminAction,
  AdminList,
  AdminRow,
  AdminField,
  adminTime,
} from "~/components/admin/admin-form";
import { FormError } from "~/components/ui";
import { DeleteButton } from "~/components/admin/confirm-change";
import { requireAdmin } from "~/lib/admin.server";
import type { Route } from "./+types/admin-content";
import { noindexPageMeta } from "~/lib/seo";
import "~/styles/admin.css";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = await requireAdmin(context, request);
  return { rows: await adminRepo.listAnnouncements(db) };
}

export function meta() {
  return noindexPageMeta("Admin · Content | Foxing");
}

const PLACEMENTS = ["banner", "home", "journal"] as const;

export const handle = { hydrate: true };

export default function AdminContent({ loaderData }: Route.ComponentProps) {
  const revalidator = useRevalidator();
  const reload = () => revalidator.revalidate();

  return (
    <AdminShell title="Content">
      <div className="cap-stack" data-gap="6">
        <CreateAnnouncement onDone={() => void reload()} />
        <AdminList list={loaderData} title="Announcements" empty="No announcements yet.">
          {(a) => <AnnouncementRow key={a.id} row={a} onDone={() => void reload()} />}
        </AdminList>
      </div>
    </AdminShell>
  );
}

function CreateAnnouncement({ onDone }: { onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [placement, setPlacement] = useState<(typeof PLACEMENTS)[number]>("banner");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [isActive, setIsActive] = useState(false);
  const { pending, error, setError, run } = useAdminAction({ onDone });

  async function create() {
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle || !cleanBody) {
      setError("Give the announcement a title and a body.");
      return;
    }
    const result = await run(
      "/announcements",
      {
        body: {
          title: cleanTitle,
          body: cleanBody,
          placement,
          linkUrl: linkUrl.trim() || undefined,
          linkLabel: linkLabel.trim() || undefined,
          isActive,
        },
      },
      "Could not create the announcement",
    );
    if (result) {
      setTitle("");
      setBody("");
      setPlacement("banner");
      setLinkUrl("");
      setLinkLabel("");
      setIsActive(false);
    }
  }

  return (
    <AdminCard title="New announcement">
      <div className="cap-stack">
        <AdminField label="Title" value={title} onChange={setTitle} />
        <AdminField label="Body" value={body} onChange={setBody} rows={3} />
        <label className="cap-field">
          <span className="fx-label">Placement</span>
          <NativeSelect
            data-fill="ground"
            value={placement}
            onChange={(e) => setPlacement(e.target.value as (typeof PLACEMENTS)[number])}
            options={PLACEMENTS.map((p) => ({ value: p, label: p }))}
          />
        </label>
        <div className="fx-admin-content-grid">
          <AdminField label="Link URL (optional)" value={linkUrl} onChange={setLinkUrl} />
          <AdminField label="Link label (optional)" value={linkLabel} onChange={setLinkLabel} />
        </div>
        <label
          className="cap-text cap-cluster"
          data-size="small"
          data-tone="muted"
          data-face="ui"
          data-gap="3"
        >
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
          />
          Active immediately
        </label>
        <AdminButton variant="primary" pending={pending} onClick={() => void create()}>
          {pending ? "Creating..." : "Create announcement"}
        </AdminButton>
        <FormError error={error} />
      </div>
    </AdminCard>
  );
}

function AnnouncementRow({
  row,
  onDone,
}: {
  row: Route.ComponentProps["loaderData"]["rows"][number];
  onDone: () => void;
}) {
  const { pending, error, run } = useAdminAction({ onDone });

  return (
    <AdminRow
      title={
        <>
          {row.title}
          {row.isActive ? (
            <span className="badge ml-2">Active</span>
          ) : (
            <span className="badge badge-quiet ml-2">Inactive</span>
          )}
        </>
      }
      meta={
        <>
          {row.placement} · {adminTime(row.createdAt)}
        </>
      }
      metaSize="tiny"
      actions={
        <>
          <AdminButton
            pending={pending}
            onClick={() =>
              void run(
                `/announcements/${row.id}`,
                { method: "PATCH", body: { isActive: !row.isActive } },
                "Could not update",
              )
            }
          >
            {row.isActive ? "Deactivate" : "Activate"}
          </AdminButton>
          <DeleteButton path={`/announcements/${row.id}`} name={row.title} onDone={onDone} />
        </>
      }
    >
      <FormError error={error} />
    </AdminRow>
  );
}
