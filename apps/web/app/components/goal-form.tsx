import { NativeSelect } from "capsomer/react/select-native";
import {
  currentGoalPeriod,
  goalLine,
  goalPacing,
  periodElapsedFraction,
  useCreateGoal,
  useDeleteGoal,
  useUpdateGoal,
} from "@foxing/client";
import type { GoalWithProgress } from "@foxing/types";
import { Meter } from "capsomer/react/meter";
import "capsomer/meter.css";
import { type ReactNode, useState } from "react";
import { RemoveButton } from "~/components/remove-button";
import { FormError, Status } from "~/components/ui";
import "~/styles/stats.css";

type Period = "year" | "month" | "week";

function useGoalDraft() {
  const [target, setTarget] = useState(12);
  const [period, setPeriod] = useState<Period>("year");
  const create = useCreateGoal();

  function add() {
    const now = new Date();
    create.fire({
      type: "books",
      target,
      periodType: period,
      ...currentGoalPeriod(period, now),
    });
  }

  return {
    target,
    setTarget,
    period,
    setPeriod,
    pending: create.pending,
    error: create.error,
    add,
  };
}

function GoalPeriodSelect({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <label className="cap-text" data-size="small" data-face="ui">
      <span className="cap-sr-only">Goal period</span>
      <NativeSelect
        value={value}
        onChange={(e) => onChange(e.target.value as Period)}
        options={[
          { value: "year", label: "this year" },
          { value: "month", label: "this month" },
          { value: "week", label: "this week" },
        ]}
      />
    </label>
  );
}

function TargetInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  // The field holds what is typed, so it can be emptied while typing; the target only takes a whole number from 1.
  const [draft, setDraft] = useState(String(value));
  const [followed, setFollowed] = useState(value);
  if (value !== followed) {
    setFollowed(value);
    setDraft(String(value));
  }
  return (
    <label className="cap-text" data-size="small" data-face="ui">
      <span className="cap-sr-only">{label}</span>
      <input
        type="number"
        min={1}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = Math.floor(Number(e.target.value));
          if (e.target.value !== "" && n >= 1) onChange(n);
        }}
        onBlur={() => {
          const n = Math.max(1, Math.floor(Number(draft)) || 1);
          setDraft(String(n));
          onChange(n);
        }}
        className="cap-input fx-goals-input"
      />
    </label>
  );
}

function GoalBadge({ tone, children }: { tone: "success" | "neutral"; children: ReactNode }) {
  return (
    <span className={tone === "success" ? "badge badge-ok" : "badge badge-quiet"}>{children}</span>
  );
}

function CheckIcon() {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

export function GoalItem({
  row,
  active,
  now,
}: {
  row: GoalWithProgress;
  active: boolean;
  now: Date;
}) {
  const { goal, progress } = row;
  const [editing, setEditing] = useState(false);
  const [target, setTarget] = useState(goal.target);
  const update = useUpdateGoal();
  const remove = useDeleteGoal();
  const error = update.error ?? remove.error;
  const complete = goal.target > 0 && progress >= goal.target;
  const pacing =
    active && !complete
      ? goalPacing(progress, goal.target, periodElapsedFraction(goal.periodType, now))
      : null;

  async function save() {
    if (await update.run({ id: goal.id, target })) setEditing(false);
  }

  return (
    <li
      className={
        complete ? "cap-card cap-stack fx-goal fx-goal-done" : "cap-card cap-stack fx-goal"
      }
      data-gap="5"
    >
      <div className="fx-baseline-between">
        <span className="cap-cluster fx-ui-text fx-goals-label">
          <span>{goalLine(goal)}</span>
          {complete ? (
            <GoalBadge tone="success">
              <CheckIcon /> Goal reached
            </GoalBadge>
          ) : pacing?.onTrack ? (
            <GoalBadge tone="success">On track</GoalBadge>
          ) : pacing ? (
            <GoalBadge tone="neutral">Behind by {pacing.behind}</GoalBadge>
          ) : null}
        </span>
        <div className="cap-keep cap-cluster" data-gap="4">
          <button
            type="button"
            aria-expanded={editing}
            // The number typed and left is forgotten: the next Edit starts from the goal's own.
            onClick={() => {
              setEditing((v) => !v);
              setTarget(goal.target);
            }}
            className="fx-text-btn"
          >
            {editing ? "Cancel" : "Edit"}
            <span className="cap-sr-only"> your goal of {goalLine(goal)}</span>
          </button>
          <RemoveButton
            title={`Remove your goal of ${goalLine(goal)}?`}
            body="The books you finished stay in your record."
            className="fx-text-btn"
            disabled={remove.pending}
            remove={() => remove.run({ id: goal.id })}
          />
        </div>
      </div>

      <Meter
        label="Progress"
        value={progress}
        max={goal.target}
        tone={complete ? "ok" : undefined}
        valueText={goalLine(goal, progress)}
      />

      {editing ? (
        <form
          className="cap-cluster"
          data-gap="3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <TargetInput label="New target" value={target} onChange={setTarget} />
          <button type="submit" disabled={update.pending} className="cap-btn" data-size="sm">
            Save
          </button>
        </form>
      ) : null}
      <Status>{update.pending ? "Saving..." : null}</Status>

      <FormError error={error} />
    </li>
  );
}

export function CreateGoal() {
  const { target, setTarget, period, setPeriod, pending, error, add } = useGoalDraft();

  return (
    <section className="cap-card cap-stack" data-gap="5">
      <div className="cap-stack" data-gap="3">
        <p className="fx-field-label">Set a new goal, in books</p>
        <form
          className="cap-cluster"
          data-gap="3"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <TargetInput label="Number of books" value={target} onChange={setTarget} />
          <GoalPeriodSelect value={period} onChange={setPeriod} />
          <button
            type="submit"
            disabled={pending}
            className="cap-btn"
            data-variant="primary"
            data-size="sm"
          >
            Set goal
          </button>
        </form>
      </div>
      <Status>{pending ? "Saving..." : null}</Status>
      <FormError error={error} />
    </section>
  );
}
