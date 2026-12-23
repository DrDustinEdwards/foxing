import { adminRepo } from "@foxing/core";
import { useRevalidator } from "react-router";
import { ButtonLink } from "capsomer/react/link";
import { AdminShell } from "~/components/admin/admin-shell";
import { AdminList, AdminRow, AdminSearch } from "~/components/admin/admin-form";
import { FormError } from "~/components/ui";
import { SuspendButton, useAdminChange } from "~/components/admin/confirm-change";
import { requireAdmin, adminPage } from "~/lib/admin.server";
import type { Route } from "./+types/admin-users";
import { noindexPageMeta } from "~/lib/seo";
import "~/styles/admin.css";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env, db } = await requireAdmin(context, request);
  return adminPage(request, (page) => adminRepo.listUsers(db, { ...page, admins: env }));
}

export function meta() {
  return noindexPageMeta("Admin · Users | Foxing");
}

export default function AdminUsers({ loaderData }: Route.ComponentProps) {
  const revalidator = useRevalidator();
  const reload = () => revalidator.revalidate();

  return (
    <AdminShell title="Users">
      <div className="cap-stack" data-gap="6">
        <AdminSearch q={loaderData.q} label="Search by username or name" />
        <AdminList list={loaderData} empty="No readers match that search.">
          {(u) => <UserRow key={u.id} user={u} onDone={() => void reload()} />}
        </AdminList>
      </div>
    </AdminShell>
  );
}

function UserRow({
  user,
  onDone,
}: {
  user: Route.ComponentProps["loaderData"]["rows"][number];
  onDone: () => void;
}) {
  const suspend = useAdminChange({ onDone });

  return (
    <AdminRow
      title={
        <>
          @{user.username}
          <span className="badge badge-quiet ml-2">{user.tier === "plus" ? "Plus" : "Free"}</span>
          {user.isSuspended ? (
            <span className="ml-2 fx-admin-users-caps">Suspended</span>
          ) : (
            <span className="badge ml-2">Active</span>
          )}
        </>
      }
      meta={<>{user.displayName ?? "No name set"}</>}
      actions={
        <>
          <SuspendButton user={user} suspend={suspend} />
          <ButtonLink to={`/admin/users/${user.id}`}>View</ButtonLink>
        </>
      }
    >
      <FormError error={suspend.error} />
      {suspend.dialog}
    </AdminRow>
  );
}

export const handle = { hydrate: true };
