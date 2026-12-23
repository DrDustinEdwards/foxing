import { AdminCard, AdminShell } from "~/components/admin/admin-shell";
import { cloudflareContext } from "~/context";
import { requireAdmin } from "~/lib/admin.server";
import { FEATURE_SECTIONS, NOT_OPEN, PLUS_FEATURES } from "~/lib/features";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/admin-features";

export async function loader({ context, request }: Route.LoaderArgs) {
  await requireAdmin(context.get(cloudflareContext).env, request);
  return null;
}

export function meta() {
  return noindexPageMeta("Admin · Features | Foxing");
}

export const handle = { hydrate: true };

/** Every feature, from the list /features draws: what readers have, and what is not open yet. */
export default function AdminFeatures() {
  const groups = [
    { title: "Not open yet", items: NOT_OPEN.map((f) => `${f.text}. Needs: ${f.needs}.`) },
    ...FEATURE_SECTIONS.map((s) => ({ title: s.heading, items: s.items.map((f) => f.text) })),
    { title: "Foxing Plus", items: PLUS_FEATURES },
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
