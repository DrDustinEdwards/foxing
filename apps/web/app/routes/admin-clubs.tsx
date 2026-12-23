import { adminRepo } from "@foxing/core";
import { useState } from "react";
import { useRevalidator } from "react-router";
import { ButtonLink } from "capsomer/react/link";
import { AdminCard, AdminShell } from "~/components/admin/admin-shell";
import {
  AdminButton,
  adminInputClass,
  useAdminAction,
  AdminRow,
} from "~/components/admin/admin-form";
import { FormError } from "~/components/ui";
import { adminLoaderBase } from "~/lib/admin.server";
import type { Route } from "./+types/admin-clubs";
import { noindexPageMeta } from "~/lib/seo";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = await adminLoaderBase(context, request);
  const q = new URL(request.url).searchParams.get("q")?.trim() || undefined;
  const clubs = await adminRepo.listClubsAdmin(db, { q });
  return { q: q ?? "", clubs };
}

export function meta() {
  return noindexPageMeta("Admin · Clubs | Foxing");
}

export const handle = { hydrate: true };

export default function AdminClubs({ loaderData }: Route.ComponentProps) {
  const { q, clubs } = loaderData;
  const revalidator = useRevalidator();
  const reload = () => revalidator.revalidate();

  return (
    <AdminShell title="Clubs">
      <div className="cap-stack" data-gap="6">
        <AdminCard>
          <form method="get" className="cap-cluster" data-gap="3">
            <input
              name="q"
              defaultValue={q}
              placeholder="Club name"
              aria-label="Club name"
              className={adminInputClass}
            />
            <AdminButton variant="primary" type="submit">
              Search
            </AdminButton>
          </form>
        </AdminCard>

        <AdminCard>
          {clubs.length === 0 ? (
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              No clubs match this search.
            </p>
          ) : (
            <ul className="divided">
              {clubs.map((c) => (
                <ClubRow key={c.id} club={c} onDone={() => void reload()} />
              ))}
            </ul>
          )}
        </AdminCard>
      </div>
    </AdminShell>
  );
}

function ClubRow({
  club,
  onDone,
}: {
  club: Route.ComponentProps["loaderData"]["clubs"][number];
  onDone: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const { pending, error, run } = useAdminAction({ onDone });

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
          {club.slug ? `/${club.slug}` : "No slug"} · {club.visibility}
        </>
      }
      actions={
        <>
          {club.slug ? <ButtonLink to={`/reads/${club.slug}`}>View</ButtonLink> : null}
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
          {confirming ? (
            <>
              <AdminButton
                variant="danger"
                pending={pending}
                onClick={() =>
                  void run(`/clubs/${club.id}`, { method: "DELETE" }, "Could not delete")
                }
              >
                Confirm delete
              </AdminButton>
              <AdminButton pending={pending} onClick={() => setConfirming(false)}>
                Cancel
              </AdminButton>
            </>
          ) : (
            <AdminButton variant="danger" pending={pending} onClick={() => setConfirming(true)}>
              Delete
            </AdminButton>
          )}
        </>
      }
    >
      <FormError error={error} />
    </AdminRow>
  );
}
