import { FatalError, RetryableError } from "eve/workflow";
import {
  AutumnError,
  AutumnRateLimitedError,
  type AutumnFailure,
} from "@/features/autumn/errors";
import type { AutumnRow, AutumnStartInput } from "@/features/autumn/types";
import { autumn } from "./autumn";

// Runs one Autumn task from start to rows, inside a workflow tool body.
// Autumn has no webhooks, so each check long-polls: Autumn holds the request
// until the task changes (up to WAIT_SECONDS), so "done" is seen the moment
// it happens with no sleep between checks. Each check is a step, so replays
// reuse its result.

const WAIT_SECONDS = 25; // the client times out at 30s
const MAX_RUN_MS = 30 * 60 * 1000;

export type AutumnRunResult = {
  taskId: string;
  rows: AutumnRow[];
  creditsUsed: number;
};

export async function runAutumnTask(
  input: AutumnStartInput,
  signal: AbortSignal,
): Promise<AutumnRunResult> {
  const { taskId, startedAt } = await startStep(input);

  for (;;) {
    if (signal.aborted) {
      await stopStep(taskId);
      throw new Error("Autumn research was cancelled.");
    }

    const status = await stateStep(taskId);
    if (status.done) {
      if (status.state !== "completed") {
        throw new Error(
          `Autumn research ${status.state}: ${status.error ?? "no reason given"}.`,
        );
      }
      const rows = await rowsStep(taskId);
      return { taskId, rows, creditsUsed: status.creditsUsed };
    }

    if (status.checkedAt - startedAt > MAX_RUN_MS) {
      await stopStep(taskId);
      throw new Error("Autumn research took longer than 30 minutes and was stopped.");
    }
  }
}

// Rate limits and network blips retry the step. Anything else fails the run.
function toStepError(failure: AutumnFailure): Error {
  if (failure instanceof AutumnRateLimitedError) {
    return new RetryableError(failure.message, {
      retryAfter: failure.retryAfterSeconds * 1000,
    });
  }
  if (failure instanceof AutumnError && failure.retryable) {
    return new RetryableError(failure.message);
  }
  return new FatalError(failure.message);
}

async function startStep(input: AutumnStartInput) {
  "use step";
  const client = await autumn();
  const started = await client.startTask(input);
  if (started.err) {
    throw toStepError(started.val);
  }
  // Clocks belong in steps: the workflow body must replay the same way.
  return { taskId: started.val.taskId, startedAt: Date.now() };
}

async function stateStep(taskId: string) {
  "use step";
  const client = await autumn();
  const state = await client.getState(taskId, WAIT_SECONDS);
  if (state.err) {
    throw toStepError(state.val);
  }
  return { ...state.val, checkedAt: Date.now() };
}

async function rowsStep(taskId: string) {
  "use step";
  const client = await autumn();
  const page = await client.getRows(taskId, null);
  if (page.err) {
    throw toStepError(page.val);
  }
  return page.val.rows;
}

async function stopStep(taskId: string) {
  "use step";
  const client = await autumn();
  await client.stopTask(taskId);
}
