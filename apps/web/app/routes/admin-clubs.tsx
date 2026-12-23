import { adminRepo } from "@foxing/core";
import { useRevalidator } from "react-router";
import { ButtonLink } from "capsomer/react/link";
import { AdminShell } from "~/components/admin/admin-shell";
import {
  AdminButton,
  useAdminAction,
  AdminList,
  AdminRow,
  AdminSearch,
} from "~/components/admin/admin-form";
import { FormError } from "~/components/ui";
import { useAdminChange } from "~/components/admin/confirm-change";
import { requireAdmin, adminPage } from "~/lib/admin.server";
import type { Route } from "./+types/admin-clubs";
import { noindexPageMeta } from "~/lib/seo";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = await requireAdmin(context, request);
  return adminPage(request, (page) => adminRepo.listClubsAdmin(db, page));
}

export function meta() {
  return noindexPageMeta("Admin · Clubs | Foxing");
}

export const handle = { hydrate: true };

export default function AdminClubs({ loaderData }: Route.ComponentProps) {
  const revalidator = useRevalidator();
  const reload = () => revalidator.revalidate();

  return (
    <AdminShell title="Clubs">
      <div className="cap-stack" data-gap="6">
        <AdminSearch q={loaderData.q} label="Club or read name" />
        <AdminList list={loaderData} empty="No clubs or reads match this search.">
          {(c) => <ClubRow key={c.id} club={c} onDone={() => void reload()} />}
        </AdminList>
      </div>
    </AdminShell>
  );
}

function ClubRow({
  club,
  onDone,
}: {
  club: Route.ComponentProps["loaderData"]["rows"][number];
  onDone: () => void;
}) {
  const { pending, error, run } = useAdminAction({ onDone });
  const erase = useAdminChange({ onDone });

  return (
    <AdminRow
      title={
        <>
          {club.name}
          {club.isVerified ? (
            <span className="badge ml-2">Verified</span>
          ) : (
            <span className="badge badge-quiet ml-2">Unverified</span>
          )}
        </>
      }
      meta={
        <>
          {club.kind === "club" ? "Book club" : "Read"} · {club.slug ? `/${club.slug}` : "No slug"}{" "}
          · {club.visibility}
        </>
      }
      actions={
        <>
          {club.slug ? <ButtonLink to={`/${club.kind}s/${club.slug}`}>View</ButtonLink> : null}
          <AdminButton
            pending={pending}
            onClick={() =>
              void run(
                `/clubs/${club.id}/verify`,
                { body: { on: !club.isVerified } },
                "Could not update",
              )
            }
          >
            {club.isVerified ? "Unverify" : "Verify"}
          </AdminButton>
          <AdminButton
            variant="danger"
            pending={erase.pending}
            onClick={() =>
              void erase.request({ path: `/clubs/${club.id}`, method: "DELETE", label: "Delete" })
            }
          >
            Delete
          </AdminButton>
        </>
      }
    >
      <FormError error={error ?? erase.error} />
      {erase.dialog}
    </AdminRow>
  );
}
