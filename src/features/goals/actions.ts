"use server";

import { getMe } from "@/features/auth/me";
import { deleteSavedGoal, listSavedGoals, saveGoal, type SavedGoal } from "./goals";

const MAX_GOAL_LENGTH = 280;

type SaveResult =
  | { ok: true; goals: SavedGoal[] }
  | { ok: false; error: string };

export async function saveGoalAction(text: string): Promise<SaveResult> {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: "Enter a goal first." };
  if (trimmed.length > MAX_GOAL_LENGTH) {
    return { ok: false, error: "Goal is too long." };
  }

  const me = await getMe();
  if (!me) return { ok: false, error: "Sign in to save goals." };

  const saved = await saveGoal(me.userId, trimmed);
  if (saved.err) return { ok: false, error: saved.val.message };

  const list = await listSavedGoals(me.userId);
  if (list.err) return { ok: false, error: list.val.message };
  return { ok: true, goals: list.val };
}

export async function deleteGoalAction(id: number): Promise<SaveResult> {
  const me = await getMe();
  if (!me) return { ok: false, error: "Sign in first." };

  const removed = await deleteSavedGoal(me.userId, id);
  if (removed.err) return { ok: false, error: removed.val.message };

  const list = await listSavedGoals(me.userId);
  if (list.err) return { ok: false, error: list.val.message };
  return { ok: true, goals: list.val };
}

export async function listGoalsAction(): Promise<SavedGoal[]> {
  const me = await getMe();
  if (!me) return [];
  const list = await listSavedGoals(me.userId);
  if (list.err) return [];
  return list.val;
}
