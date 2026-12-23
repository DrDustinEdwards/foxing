import { REPORTED, reportReason } from "@foxing/client";
import { count } from "@foxing/client/read-words";
import { reportCopiesRepo, safetyRepo } from "@foxing/core";
import { formatDate } from "capsomer/behavior/time";
import { ButtonLink } from "capsomer/react/link";
import { useState } from "react";
import { useRevalidator } from "react-router";
import {
  AdminButton,
  AdminField,
  AdminList,
  AdminRow,
  adminTime,
  useAdminAction,
} from "~/components/admin/admin-form";
import { FormError } from "~/components/ui";
import { AdminShell } from "~/components/admin/admin-shell";
import { requireAdmin, adminPage } from "~/lib/admin.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/admin-reports";
import "~/styles/admin.css";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = await requireAdmin(context, request);
  const [reports, open, copies] = await Promise.all([
    adminPage(request, ({ limit, offset }) => safetyRepo.listOpenReports(db, limit, offset)),
    safetyRepo.countOpenReports(db),
    reportCopiesRepo.listCopies(db),
  ]);
  return { reports, open, copies };
}

export function meta() {
  return noindexPageMeta("Admin · Reports | Foxing");
}

export const handle = { hydrate: true };

export default function AdminReports({ loaderData }: Route.ComponentProps) {
  const { reports, open, copies } = loaderData;
  const revalidator = useRevalidator();
  const reload = () => void revalidator.revalidate();

  return (
    <AdminShell title="Reports">
      <AdminList
        list={reports}
        title={open > 0 ? count(open, "open report") : undefined}
        empty="No open reports."
      >
        {(r) => <ReportRow key={r.id} report={r} onDone={reload} />}
      </AdminList>
      {copies.length > 0 ? (
        <AdminList list={{ rows: copies }} title="Child safety records" empty="">
          {(c) => <CopyRow key={c.id} copy={c} onDone={reload} />}
        </AdminList>
      ) : null}
    </AdminShell>
  );
}

/** The words reported, and the reporter's note. */
function Said({ text, note }: { text: string | null; note: string | null }) {
  return (
    <>
      {text ? (
        <p className="cap-text" data-size="small" data-face="ui">
          {text}
        </p>
      ) : null}
      {note ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          Note: {note}
        </p>
      ) : null}
    </>
  );
}

type Run = ReturnType<typeof useAdminAction>["run"];

/** Written down after the admin has filed the report at NCMEC: it takes the piece down and keeps the record for a year. */
function SentForm({ id, pending, run }: { id: string; pending: boolean; run: Run }) {
  const [reference, setReference] = useState("");
  return (
    <form
      className="cap-cluster"
      data-gap="3"
      data-align="end"
      onSubmit={(e) => {
        e.preventDefault();
        void run(`/reports/${id}`, { body: { status: "sent", reference } }, "Could not save");
      }}
    >
      <AdminField label="CyberTipline report number" value={reference} onChange={setReference} />
      <AdminButton type="submit" pending={pending} disabled={!reference.trim()}>
        Sent to NCMEC, keep one year
      </AdminButton>
    </form>
  );
}

function CopyRow({
  copy: { id, record, sentAt, sentReference, keepUntil },
  onDone,
}: {
  copy: Route.ComponentProps["loaderData"]["copies"][number];
  onDone: () => void;
}) {
  const { pending, error, run } = useAdminAction({ onDone });
  const who = (p: typeof record.reported) =>
    p ? [p.username && `@${p.username}`, p.email, p.ip].filter(Boolean).join(", ") : "nobody";

  return (
    <AdminRow
      title={
        sentAt
          ? `Sent ${formatDate(sentAt, { style: "medium" })}, number ${sentReference}`
          : `${reportReason(record.reason)}: an account was deleted before this was answered`
      }
      meta={`${REPORTED[record.targetType]} · reported ${adminTime(record.reportedAt)}`}
      actions={
        sentAt ? null : (
          <AdminButton
            pending={pending}
            onClick={() =>
              void run(`/reports/${id}`, { body: { status: "dismissed" } }, "Could not update")
            }
          >
            Nothing to send
          </AdminButton>
        )
      }
    >
      <p className="cap-text" data-size="small" data-face="ui">
        About {who(record.reported)}. Reported by{" "}
        {record.reporter && record.reporter.id === record.reported?.id
          ? "Foxing's check"
          : who(record.reporter)}
        .{record.read ? ` In ${record.read}.` : ""}
        {keepUntil ? ` Kept until ${formatDate(keepUntil, { style: "medium" })}.` : ""}
      </p>
      <Said text={record.text} note={record.note} />
      {record.image ? <ReportedPicture id={id} /> : null}
      {sentAt ? null : <SentForm id={id} pending={pending} run={run} />}
      <FormError error={error} />
    </AdminRow>
  );
}

function ReportRow({
  report,
  onDone,
}: {
  report: Route.ComponentProps["loaderData"]["reports"]["rows"][number];
  onDone: () => void;
}) {
  const { pending, error, run } = useAdminAction({ onDone });
  const close = (status: "actioned" | "dismissed") =>
    void run(`/reports/${report.id}`, { body: { status } }, "Could not update");
  const sent = <SentForm id={report.id} pending={pending} run={run} />;

  return (
    <AdminRow
      title={`${reportReason(report.reason)}: ${report.reported ? `@${report.reported}` : "deleted reader"}`}
      meta={`${REPORTED[report.targetType]} · ${report.held ? "held by Foxing's check, nobody has seen it" : `reported by @${report.reporter ?? "unknown"}`} · ${adminTime(report.createdAt)}`}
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
      <Said text={report.content} note={report.note} />
      {report.hasPhoto ? <ReportedPicture id={report.id} /> : null}
      {report.reason === "child_safety" ? (
        sent
      ) : (
        <details className="cap-stack" data-gap="3">
          <summary className="cap-text" data-size="small" data-face="ui">
            This is about a child
          </summary>
          {sent}
        </details>
      )}
      <FormError error={error} />
    </AdminRow>
  );
}

/** Not fetched until the admin asks: a reported picture may be one nobody should meet by surprise. */
function ReportedPicture({ id }: { id: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="cap-stack" data-gap="3">
      <div>
        <AdminButton aria-expanded={shown} onClick={() => setShown((v) => !v)}>
          {shown ? "Hide the picture" : "Show the picture"}
        </AdminButton>
      </div>
      {shown ? (
        <img
          className="fx-reported-picture"
          src={`/api/v1/admin/reports/${id}/photo`}
          alt="What was reported"
        />
      ) : null}
    </div>
  );
}
