import { NativeSelect } from "capsomer/react/select-native";
import { currentGoalPeriod, useCreateGoal } from "@foxing/client";
import { useState } from "react";
import "~/styles/stats.css";

type Period = "year" | "month" | "week";

export function useGoalDraft() {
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

export function GoalPeriodSelect({
  value,
  onChange,
}: {
  value: Period;
  onChange: (p: Period) => void;
}) {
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

export function TargetInput({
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
