import { FatalError, RetryableError, sleep } from "eve/workflow";
import {
  AutumnError,
  AutumnRateLimitedError,
  type AutumnFailure,
} from "@/features/autumn/errors";
import type { AutumnRow, AutumnStartInput } from "@/features/autumn/types";
import { autumn } from "./autumn";

// Runs one Autumn task from start to rows, inside a workflow tool body.
// Autumn takes minutes, so the body sleeps between checks. A sleep holds
// no compute, and each check is a step so replays reuse its result.

const POLL_EVERY = "10s";
const MAX_CHECKS = 180; // 180 checks x 10s = 30 minutes

export type AutumnRunResult = {
  taskId: string;
  rows: AutumnRow[];
  creditsUsed: number;
};

export async function runAutumnTask(
  input: AutumnStartInput,
  signal: AbortSignal,
): Promise<AutumnRunResult> {
  const taskId = await startStep(input);

  for (let check = 0; check < MAX_CHECKS; check += 1) {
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

    await sleep(POLL_EVERY);
  }

  await stopStep(taskId);
  throw new Error("Autumn research took longer than 30 minutes and was stopped.");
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
  return started.val.taskId;
}

async function stateStep(taskId: string) {
  "use step";
  const client = await autumn();
  const state = await client.getState(taskId);
  if (state.err) {
    throw toStepError(state.val);
  }
  return state.val;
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
