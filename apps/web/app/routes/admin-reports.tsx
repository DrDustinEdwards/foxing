import { REPORT_REASONS } from "@foxing/client";
import { safetyRepo } from "@foxing/core";
import { formatDate } from "capsomer/behavior/time";
import { ButtonLink } from "capsomer/react/link";
import { useRevalidator } from "react-router";
import { AdminButton, AdminError, AdminRow, useAdminAction } from "~/components/admin/admin-form";
import { AdminCard, AdminShell } from "~/components/admin/admin-shell";
import { adminLoaderBase } from "~/lib/admin.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/admin-reports";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = await adminLoaderBase(context, request);
  return { reports: await safetyRepo.listOpenReports(db) };
}

export function meta() {
  return noindexPageMeta("Admin · Reports | Foxing");
}

export const handle = { hydrate: true };

const TARGETS: Record<string, string> = {
  club_post: "Club post",
  club_thread: "Club thread",
  annotation: "Note in a book",
  profile: "Profile",
  book_review: "Book review",
  reader_list: "List",
  ai_answer: "AI answer",
  read: "Read",
  message: "Message between two readers",
};

export default function AdminReports({ loaderData }: Route.ComponentProps) {
  const { reports } = loaderData;
  const revalidator = useRevalidator();

  return (
    <AdminShell title="Reports">
      <AdminCard>
        {reports.length === 0 ? (
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            No open reports.
          </p>
        ) : (
          <ul className="divided">
            {reports.map((r) => (
              <ReportRow key={r.id} report={r} onDone={() => void revalidator.revalidate()} />
            ))}
          </ul>
        )}
      </AdminCard>
    </AdminShell>
  );
}

function ReportRow({
  report,
  onDone,
}: {
  report: Route.ComponentProps["loaderData"]["reports"][number];
  onDone: () => void;
}) {
  const { pending, error, run } = useAdminAction({ onDone });
  const close = (status: "actioned" | "dismissed") =>
    void run(`/reports/${report.id}`, { body: { status } }, "Could not update");
  const reason = REPORT_REASONS.find((r) => r.value === report.reason)?.label ?? report.reason;

  return (
    <AdminRow
      title={`${reason}: ${report.reported ? `@${report.reported}` : "deleted reader"}`}
      meta={`${TARGETS[report.targetType] ?? report.targetType} · ${report.held ? "held by Foxing's check, nobody has seen it" : `reported by @${report.reporter ?? "unknown"}`} · ${formatDate(report.createdAt, { style: "medium", time: true })}`}
      actions={
        <>
          {report.reportedUserId ? (
            <ButtonLink to={`/admin/users/${report.reportedUserId}`}>View reader</ButtonLink>
          ) : null}
          <AdminButton pending={pending} onClick={() => close("dismissed")}>
            {report.held ? "Let it through" : "Dismiss"}
          </AdminButton>
          <AdminButton variant="primary" pending={pending} onClick={() => close("actioned")}>
            {report.held ? "Take it down" : "Mark handled"}
          </AdminButton>
        </>
      }
    >
      {report.content ? (
        <p className="cap-text" data-size="small" data-face="ui">
          {report.content}
        </p>
      ) : null}
      {report.note ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          Note: {report.note}
        </p>
      ) : null}
      <AdminError error={error} />
    </AdminRow>
  );
}
