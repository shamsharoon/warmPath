import { Err, Ok, type Result } from "ts-results";
import { DBError, type NotConnectedError } from "@/lib/errors";
import { createAdminClient } from "@/lib/supabase/admin";

// Goals a signed-in user has chosen to keep. Opportunity Radar MVP: the
// goal persists so the user can return to it. Background refresh and change
// detection come later. Reads and writes go through the service role, like
// user_brand_deals.

export type SavedGoal = { id: number; text: string; createdAt: string };

type Failure = DBError | NotConnectedError;

type Row = { id: number; text: string; created_at: string };

export async function listSavedGoals(
  userId: string,
): Promise<Result<SavedGoal[], Failure>> {
  const client = createAdminClient();
  if (client.err) return Err(client.val);
  const { data, error } = await client.val
    .from("saved_goals")
    .select("id, text, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .returns<Row[]>();
  if (error) {
    return Err(new DBError(error, "Could not read your saved goals."));
  }
  return Ok((data ?? []).map((row) => ({ id: row.id, text: row.text, createdAt: row.created_at })));
}

export async function saveGoal(
  userId: string,
  text: string,
): Promise<Result<SavedGoal, Failure>> {
  const client = createAdminClient();
  if (client.err) return Err(client.val);
  const { data, error } = await client.val
    .from("saved_goals")
    .insert({ user_id: userId, text })
    .select("id, text, created_at")
    .single<Row>();
  if (error || !data) {
    return Err(new DBError(error, "Could not save your goal."));
  }
  return Ok({ id: data.id, text: data.text, createdAt: data.created_at });
}

export async function deleteSavedGoal(
  userId: string,
  id: number,
): Promise<Result<void, Failure>> {
  const client = createAdminClient();
  if (client.err) return Err(client.val);
  const { error } = await client.val
    .from("saved_goals")
    .delete()
    .eq("user_id", userId)
    .eq("id", id);
  if (error) {
    return Err(new DBError(error, "Could not delete that goal."));
  }
  return Ok(undefined);
}
