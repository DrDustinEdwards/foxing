import { Link } from "capsomer/react/link";
import { adminRepo } from "@foxing/core";
import { AdminList, adminTime } from "~/components/admin/admin-form";
import { AdminCard, AdminShell } from "~/components/admin/admin-shell";
import { requireAdmin, adminPage } from "~/lib/admin.server";
import type { Route } from "./+types/admin";
import { noindexPageMeta } from "~/lib/seo";
import "~/styles/admin.css";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = await requireAdmin(context, request);
  const [stats, audit] = await Promise.all([
    adminRepo.getAdminStats(db),
    adminPage(request, ({ limit, offset }) => adminRepo.listAuditLog(db, limit, offset)),
  ]);
  return { stats, audit };
}

export function meta() {
  return noindexPageMeta("Admin | Foxing");
}

/** What an action was done to: "id: b_12, title: Emma". */
const auditTarget = (params: Record<string, unknown>) =>
  Object.entries(params)
    .filter(([, value]) => value != null)
    .map(
      ([key, value]) =>
        `${key}: ${typeof value === "object" ? JSON.stringify(value) : String(value)}`,
    )
    .join(", ");

export default function AdminDashboard({ loaderData }: Route.ComponentProps) {
  const { stats, audit } = loaderData;
  const tiles = [
    { label: "readers", value: stats.totalUsers, sub: `${stats.plusUsers} Plus` },
    { label: "books", value: stats.totalBooks, sub: `${stats.staffPicks} featured` },
    { label: "clubs", value: stats.totalClubs, sub: null },
    { label: "journal live", value: stats.publishedJournal, sub: null },
    { label: "BOTM live", value: stats.publishedBotm, sub: null },
    { label: "suspended", value: stats.suspendedUsers, sub: null },
    {
      label: "shop clicks, 30 days",
      value: stats.shopClicks.bookshop + stats.shopClicks.amazon,
      sub: `${stats.shopClicks.bookshop} Bookshop, ${stats.shopClicks.amazon} Amazon`,
    },
    {
      label: "connected apps",
      value: stats.connectedApps.all,
      sub: `${stats.connectedApps.used} used in 30 days`,
    },
  ];

  return (
    <AdminShell title="Overview">
      <div className="fx-admin-grid">
        {tiles.map((t) => (
          <div key={t.label} className="cap-card">
            <p className="cap-title" data-size="2">
              {t.value}
            </p>
            <p className="fx-small-dim">{t.label}</p>
            {t.sub ? <p className="fx-small-dim">{t.sub}</p> : null}
          </div>
        ))}
      </div>

      <div className="fx-admin-grid-2">
        <AdminCard title="Recent signups">
          {stats.recentSignups.length === 0 ? (
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              No readers yet.
            </p>
          ) : (
            <ul className="divided">
              {stats.recentSignups.map((u) => (
                <li key={u.id} className="py-2 cap-spread" data-gap="4" data-align="center">
                  <Link to={`/admin/users/${u.id}`} className="fx-ui-muted fx-admin-link">
                    @{u.username}
                  </Link>
                  <span className="cap-text" data-size="tiny" data-tone="dim" data-face="mono">
                    {u.tier === "plus" ? "Plus" : "Free"} · {adminTime(u.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </AdminCard>

        <AdminList list={audit} title="Admin actions" empty="No admin actions logged yet.">
          {(a) => (
            <li key={a.id} className="py-2 cap-stack" data-gap="1">
              <div className="cap-spread" data-gap="4" data-align="center">
                <span className="fx-small-dim">{a.action}</span>
                <span className="cap-text" data-size="tiny" data-tone="dim" data-face="mono">
                  {a.actor ?? "System"} · {adminTime(a.performedAt)}
                </span>
              </div>
              {a.params ? <p className="cap-muted">{auditTarget(a.params)}</p> : null}
            </li>
          )}
        </AdminList>
      </div>
    </AdminShell>
  );
}

export const handle = { hydrate: true };
