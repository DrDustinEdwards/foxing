import { adminRepo, catalogRepo } from "@foxing/core";
import { useState } from "react";
import { useNavigate, useRevalidator } from "react-router";
import { Link } from "capsomer/react/link";
import { formatDate } from "capsomer/behavior/time";
import { AdminCard, AdminShell } from "~/components/admin/admin-shell";
import {
  AdminButton,
  adminInputClass,
  adminTime,
  useAdminAction,
} from "~/components/admin/admin-form";
import { FormError } from "~/components/ui";
import { SuspendButton, useAdminChange } from "~/components/admin/confirm-change";
import { requireAdmin } from "~/lib/admin.server";
import type { Route } from "./+types/admin-user-detail";
import { noindexPageMeta } from "~/lib/seo";
import "~/styles/admin.css";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { env, db } = await requireAdmin(context, request);
  const [user, stats] = await Promise.all([
    adminRepo.getUserDetail(db, params.id, env),
    adminRepo.getUserActivityStats(db, params.id),
  ]);
  if (!user) throw new Response("Not found", { status: 404 });
  return { user, stats };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(
    loaderData ? `Admin · @${loaderData.user.username} | Foxing` : "Admin · User | Foxing",
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="cap-stack" data-gap="1">
      <p className="fx-caps fx-admin-user-detail-caps">{label}</p>
      <p className="fx-ui-text">{children}</p>
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="cap-text cap-card fx-admin-user-detail-card" data-align="center">
      <p className="cap-title" data-size="3">
        {value}
      </p>
      <p className="fx-caps fx-admin-user-detail-caps-2">{label}</p>
    </div>
  );
}

export default function AdminUserDetail({ loaderData }: Route.ComponentProps) {
  const { user, stats } = loaderData;
  const revalidator = useRevalidator();
  const suspend = useAdminChange({ onDone: () => void revalidator.revalidate() });
  const genres = user.favoriteGenres?.length
    ? user.favoriteGenres.map(catalogRepo.genreLabel).join(", ")
    : "None set";

  return (
    <AdminShell>
      <div className="cap-stack" data-gap="3">
        <p>
          <Link to="/admin/users" className="fx-ui-muted fx-admin-user-detail-link">
            Back to users
          </Link>
        </p>
        <h1 className="fx-admin-user-detail-title">@{user.username}</h1>
      </div>

      <AdminCard
        title={user.displayName ?? "No name set"}
        action={<SuspendButton user={user} suspend={suspend} />}
      >
        <div className="fx-admin-user-detail-grid">
          <Field label="Email">{user.email ?? "Unknown"}</Field>
          <Field label="Bio">{user.bio ?? "No bio"}</Field>
          <Field label="Tier">{user.subscriptionTier === "plus" ? "Plus" : "Free"}</Field>
          <Field label="Status">{user.isSuspended ? "Suspended" : "Active"}</Field>
          <Field label="Subscription">{user.subscriptionStatus ?? "None"}</Field>
          <Field label="Admin">{user.isAdmin ? "Yes" : "No"}</Field>
          <Field label="Genres">{genres}</Field>
          <Field label="Timezone">{user.timezone ?? "Not set"}</Field>
          <Field label="Onboarded">
            {user.onboardedAt ? adminTime(user.onboardedAt) : "Not onboarded"}
          </Field>
          <Field label="Last sign-in">{adminTime(user.lastSignInAt) ?? "None kept"}</Field>
          <Field label="Joined">{formatDate(user.createdAt, { style: "medium" })}</Field>
        </div>
        <FormError error={suspend.error} />
        {suspend.dialog}
      </AdminCard>

      <AdminCard title="Activity">
        <div className="fx-admin-user-detail-grid-2">
          <StatTile label="Books read" value={stats.booksFinished} />
          <StatTile label="Highlights" value={stats.highlights} />
          <StatTile label="Clubs" value={stats.clubsJoined} />
          <StatTile label="Diary" value={stats.diaryEntries} />
        </div>
      </AdminCard>

      <OperatorControls
        userId={user.id}
        username={user.username}
        isPlus={user.subscriptionTier === "plus"}
      />
    </AdminShell>
  );
}

function OperatorControls({
  userId,
  username,
  isPlus,
}: {
  userId: string;
  username: string;
  isPlus: boolean;
}) {
  const revalidator = useRevalidator();
  const navigate = useNavigate();
  const { pending, error, run } = useAdminAction({ onDone: () => void revalidator.revalidate() });
  const tier = useAdminChange({ onDone: () => void revalidator.revalidate() });
  const erase = useAdminChange({ onDone: () => void navigate("/admin/users") });
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [notifySent, setNotifySent] = useState(false);

  async function sendNotification() {
    setNotifySent(false);
    const result = await run(
      `/users/${userId}/notify`,
      { body: { title: title.trim(), body: body.trim() || null } },
      "Could not send",
    );
    if (result) {
      setTitle("");
      setBody("");
      setNotifySent(true);
    }
  }

  return (
    <AdminCard title="Operator controls">
      <div className="cap-stack" data-gap="6">
        <div>
          <div className="fx-admin-user-detail-row">
            <AdminButton
              pending={tier.pending}
              onClick={() =>
                void tier.request({
                  path: `/users/${userId}/tier`,
                  body: { tier: isPlus ? "free" : "plus" },
                  label: isPlus ? "Downgrade to Free" : "Upgrade to Plus",
                })
              }
            >
              {isPlus ? "Downgrade to Free" : "Upgrade to Plus"}
            </AdminButton>
          </div>
          <FormError error={tier.error} />
          {tier.dialog}
        </div>

        <div className="cap-stack fx-admin-user-detail-box" data-gap="3">
          <p
            className="cap-text"
            data-size="small"
            data-tone="ink"
            data-weight="strong"
            data-face="ui"
          >
            Send a notification
          </p>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title"
            aria-label="Title"
            maxLength={200}
            className={adminInputClass}
          />
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Message (optional)"
            aria-label="Message (optional)"
            rows={2}
            maxLength={2000}
            className={adminInputClass}
          />
          <div className="cap-cluster" data-gap="4">
            <AdminButton
              pending={pending}
              disabled={title.trim().length === 0}
              onClick={() => void sendNotification()}
            >
              Send to @{username}
            </AdminButton>
            {notifySent ? (
              <span
                className="cap-text"
                data-size="small"
                data-tone="dim"
                data-face="ui"
                role="status"
              >
                Sent.
              </span>
            ) : null}
          </div>
          <FormError error={error} />
        </div>

        <div className="cap-stack fx-admin-user-detail-box-2" data-gap="3">
          <p className="fx-ui fx-admin-user-detail-text-2">Delete account</p>
          <p className="cap-text" data-size="tiny" data-tone="muted" data-face="ui">
            Permanently erases this account and all of its data.
          </p>
          <AdminButton
            variant="danger"
            pending={erase.pending}
            onClick={() =>
              void erase.request({
                path: `/users/${userId}`,
                method: "DELETE",
                label: "Delete",
                typeToConfirm: username,
              })
            }
          >
            Delete
          </AdminButton>
          <FormError error={erase.error} />
          {erase.dialog}
        </div>
      </div>
    </AdminCard>
  );
}

export const handle = { hydrate: true };
