// What readers reported in the read, for its leader and co-leaders to answer. Who reported is never sent here. A report about a
// leader or co-leader, or about the read itself, goes to Foxing instead and is not in this list.
import { REPORT_REASONS, useCloseReadReport, useReadReports } from "@foxing/client";
import { personName } from "@foxing/client/read-words";
import type { ReadReport } from "@foxing/types";
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { Time } from "capsomer/react/time";
import { must } from "~/lib/read-form";
import { FormError, ShowMore } from "../ui";

const WHAT: Partial<Record<ReadReport["targetType"], string>> = {
  club_post: "A post",
  club_thread: "A thread",
  annotation: "A note",
};

const reasonOf = (r: ReadReport) =>
  REPORT_REASONS.find((reason) => reason.value === r.reason)?.label ?? r.reason;

export function LeadReports({ readId, club = false }: { readId: string; club?: boolean }) {
  const list = useReadReports(readId);
  const close = useCloseReadReport();
  const removing = useConfirmAction<ReadReport>();
  const reports = list.data?.pages.flatMap((p) => p.reports) ?? [];
  const asked = removing.subject;

  return (
    <div className="cap-stack" data-gap="5">
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      <p className="cap-text" data-size="small" data-tone="muted">
        {club ? "Members'" : "Readers'"} reports on what was written in this{" "}
        {club ? "club" : "read"}, and writing Foxing's check held before anyone saw it. You are not
        told who reported. To remove the person as well, use {club ? "Members" : "People"}.
      </p>
      {reports.length === 0 ? (
        <p className="cap-text" data-tone="dim">
          {list.isPending
            ? "Loading..."
            : list.isError
              ? "The reports did not load. Reload the page."
              : "No open reports."}
        </p>
      ) : (
        <ul className="cap-stack" data-gap="3">
          {reports.map((r) => (
            <li key={r.id} className="cap-stack fx-lead-chapter" data-gap="2">
              <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                {WHAT[r.targetType] ?? "Writing"} by {personName(r.reported)} ·{" "}
                {r.held ? "Held by Foxing's check, nobody has seen it" : reasonOf(r)} ·{" "}
                <Time at={r.createdAt} format="exact" />
              </span>
              <blockquote className="cap-text fx-chapter-quote">
                {r.reportedText ?? "Its text was not kept."}
              </blockquote>
              <div className="cap-cluster" data-gap="2">
                <button
                  type="button"
                  className="cap-btn"
                  disabled={close.pending}
                  aria-label={`Take down ${personName(r.reported)}'s writing`}
                  onClick={(e) => {
                    close.reset();
                    removing.ask(r, e.currentTarget);
                  }}
                >
                  Take it down
                </button>
                <button
                  type="button"
                  className="cap-btn"
                  data-variant="quiet"
                  disabled={close.pending}
                  aria-label={`Let ${personName(r.reported)}'s writing stand`}
                  onClick={() => {
                    close.reset();
                    close.fire({ readId, reportId: r.id, action: "dismiss" });
                  }}
                >
                  {r.held ? "Let it through" : "Let it stand"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <ShowMore list={list} />
      <FormError error={close.error} />
      <ConfirmDialog
        open={asked !== null}
        title="Take it down?"
        body={[
          "The read's readers stop seeing it at once. Every report of it is closed.",
          "Its writer keeps their seat.",
        ]}
        action="Take it down"
        cancelLabel="Keep it"
        perform={async () =>
          must(asked && (await close.run({ readId, reportId: asked.id, action: "remove" })))
        }
        {...removing.props}
      />
    </div>
  );
}
