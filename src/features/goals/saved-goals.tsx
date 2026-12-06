"use client";

import { Bookmark, X } from "lucide-react";
import { useState, useTransition } from "react";
import { deleteGoalAction, saveGoalAction } from "./actions";
import type { SavedGoal } from "./goals";

// Chip row of the user's saved goals. Tap to rerun the goal through Path;
// × to delete. Shown above the bottom composer. No background refresh yet —
// this is the persistence half of Opportunity Radar.

export function SavedGoals({
  goals,
  onGoalsChange,
  onPick,
  busy,
}: {
  goals: SavedGoal[];
  onGoalsChange: (next: SavedGoal[]) => void;
  onPick: (text: string) => void;
  busy: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (goals.length === 0) return null;

  function remove(id: number) {
    setError(null);
    startTransition(async () => {
      const result = await deleteGoalAction(id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onGoalsChange(result.goals);
    });
  }

  return (
    <div className="flex max-w-full flex-wrap justify-center gap-1.5 px-2 pb-1">
      {goals.slice(0, 5).map((goal) => (
        <span
          key={goal.id}
          className="pointer-events-auto relative z-10 inline-flex items-center gap-1 rounded-full border bg-card pl-3 pr-1 py-1.5 text-[12px] font-medium shadow-sm transition hover:border-foreground/40"
        >
          <button
            type="button"
            onClick={() => onPick(goal.text)}
            disabled={busy || pending}
            className="inline-flex items-center gap-1.5 disabled:opacity-50"
            title="Run this goal again"
          >
            <Bookmark className="size-3.5 text-brand" aria-hidden />
            <span className="max-w-[16rem] truncate text-foreground/85">{goal.text}</span>
          </button>
          <button
            type="button"
            onClick={() => remove(goal.id)}
            disabled={pending}
            aria-label="Delete goal"
            className="ml-0.5 grid size-6 place-items-center rounded-full text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground disabled:opacity-50"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      {error ? (
        <p role="alert" className="w-full text-center text-[11px] text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

// Small button to save the current composer text as a goal. Spawns no
// network call unless clicked.
export function SaveGoalButton({
  text,
  onSaved,
  disabled,
}: {
  text: string;
  onSaved: (next: SavedGoal[]) => void;
  disabled?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [savedText, setSavedText] = useState<string | null>(null);
  const alreadySaved = savedText !== null && savedText === text.trim();

  function save() {
    const trimmed = text.trim();
    if (!trimmed) return;
    setError(null);
    startTransition(async () => {
      const result = await saveGoalAction(trimmed);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSavedText(trimmed);
      onSaved(result.goals);
    });
  }

  if (!text.trim()) return null;

  return (
    <button
      type="button"
      onClick={save}
      disabled={disabled || pending || alreadySaved}
      title={error ?? (alreadySaved ? "Goal saved" : "Save this as a goal")}
      aria-label={alreadySaved ? "Goal saved" : "Save as goal"}
      className={`grid size-9 shrink-0 place-items-center rounded-full transition disabled:opacity-50 ${
        alreadySaved
          ? "bg-brand/20 text-brand"
          : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
      }`}
    >
      <Bookmark className={`size-4 ${alreadySaved ? "fill-current" : ""}`} aria-hidden />
    </button>
  );
}
