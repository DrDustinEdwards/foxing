// Report and Block on another reader's writing. Shows nothing on your own, or when signed out.
import { REPORT_REASONS, useBlock, useReport } from "@foxing/client";
import type { ReportReason, ReportTarget } from "@foxing/types";
import { NativeSelect } from "capsomer/react/select-native";
import { useId, useState } from "react";
import { useRouteLoaderData } from "react-router";
import { Field, INPUT } from "~/components/form-fields";
import { Swap } from "~/components/swap";
import { FormError, Status } from "~/components/ui";
import type { loader as RootLoader } from "~/root";

type Step = "report" | "block" | "sent" | "blocked" | null;

export function SafetyActions({
  person,
  targetType,
  targetId,
  onBlocked,
}: {
  person: { id: string; username: string | null; displayName: string | null } | null;
  targetType: ReportTarget;
  targetId: string;
  onBlocked?: () => void;
}) {
  const me = useRouteLoaderData<typeof RootLoader>("root")?.navUser;
  const [step, setStep] = useState<Step>(null);
  const [reason, setReason] = useState<ReportReason>("spam");
  const [note, setNote] = useState("");
  const report = useReport();
  const block = useBlock();
  const id = useId();
  if (!me || !person || person.username === me.username) return null;
  const name = person.displayName ?? person.username ?? "this reader";
  const pending = report.pending || block.pending;
  const error = step === "block" ? block.error : report.error;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!person) return;
    if (step === "block") {
      if (!(await block.run({ userId: person.id, on: true }))) return;
      setStep("blocked");
      onBlocked?.();
    } else if (await report.run({ targetType, targetId, reason, note: note.trim() || undefined })) {
      setStep("sent");
    }
  }

  // The form takes the place of the button that opened it and gives it back: `Swap` moves the focus with them. What was
  // done is said in a line that is always here.
  const said =
    step === "blocked"
      ? `${name} is blocked.`
      : step === "sent"
        ? "Thanks. We will look at it."
        : null;
  const body =
    step === "blocked" ? null : step === null || step === "sent" ? (
      <div className="cap-cluster" data-gap="2">
        {step === "sent" ? null : (
          <button
            type="button"
            className="cap-btn"
            data-size="sm"
            data-variant="quiet"
            aria-label={`Report ${name}`}
            onClick={() => setStep("report")}
          >
            Report
          </button>
        )}
        <button
          type="button"
          className="cap-btn"
          data-size="sm"
          data-variant="quiet"
          aria-label={`Block ${name}`}
          onClick={() => setStep("block")}
        >
          Block
        </button>
      </div>
    ) : (
      <form
        onSubmit={(e) => void submit(e)}
        className="cap-stack"
        data-gap="3"
        aria-label={step === "block" ? `Block ${name}` : "Report"}
      >
        {step === "block" ? (
          <p className="cap-text" data-size="small" data-face="ui">
            Block {name}? You will not see what they write.
          </p>
        ) : (
          <>
            <NativeSelect
              aria-label="What is wrong?"
              value={reason}
              onChange={(e) => setReason(e.target.value as ReportReason)}
              options={REPORT_REASONS}
            />
            <Field id={`${id}-note`} label="Add a note (optional)">
              <textarea
                id={`${id}-note`}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
                rows={2}
                className={INPUT}
              />
            </Field>
          </>
        )}
        <FormError error={error} />
        <div className="cap-cluster" data-gap="2">
          <button
            type="submit"
            className="cap-btn"
            data-size="sm"
            data-variant={step === "block" ? "danger" : "primary"}
            disabled={pending}
          >
            {step === "block" ? "Block" : "Send report"}
          </button>
          <button
            type="button"
            className="cap-btn"
            data-size="sm"
            data-variant="quiet"
            disabled={pending}
            onClick={() => setStep(null)}
          >
            Cancel
          </button>
        </div>
      </form>
    );
  return (
    <Swap step={step}>
      <Status data-tone={undefined}>{said}</Status>
      {body}
    </Swap>
  );
}
