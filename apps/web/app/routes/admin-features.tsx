import { AdminCard, AdminShell } from "~/components/admin/admin-shell";
import { cloudflareContext } from "~/context";
import { requireAdmin } from "~/lib/admin.server";
import { ADMIN_GROUPS } from "~/lib/admin-features.server";
import { FEATURE_SECTIONS, NOT_OPEN, PLUS_FEATURES } from "~/lib/features";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/admin-features";
import "~/styles/admin.css";

export async function loader({ context, request }: Route.LoaderArgs) {
  await requireAdmin(context.get(cloudflareContext).env, request);
  return { adminGroups: ADMIN_GROUPS };
}

export function meta() {
  return noindexPageMeta("Admin · Features | Foxing");
}

export const handle = { hydrate: true };

/** Every feature: what is not open yet, what readers have (the list /features draws), and Foxing's own. */
export default function AdminFeatures({ loaderData }: Route.ComponentProps) {
  const groups = [
    { title: "Not open yet", items: NOT_OPEN.map((f) => `${f.text}. Needs: ${f.needs}.`) },
    ...FEATURE_SECTIONS.map((s) => ({ title: s.heading, items: s.items.map((f) => f.text) })),
    { title: "Foxing Plus", items: PLUS_FEATURES },
    ...loaderData.adminGroups,
  ];
  return (
    <AdminShell title="Features">
      <div className="cap-stack" data-gap="6">
        {groups.map((g) => (
          <AdminCard key={g.title} title={g.title}>
            <ul className="divided">
              {g.items.map((item) => (
                <li key={item} className="py-2 fx-admin-label">
                  {item}
                </li>
              ))}
            </ul>
          </AdminCard>
        ))}
      </div>
    </AdminShell>
  );
}
