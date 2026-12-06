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
// until the task changes (up to WAIT_SECONDS), so new rows and "done" are
// seen the moment they happen with no sleep between checks. Each check is a
// step, so replays reuse its result.
//
// streamAutumnTask yields the rows found so far after every check, so a tool
// can show them while the research keeps going. There is no time limit:
// the task runs until Autumn finishes or the user cancels.

const WAIT_SECONDS = 25; // the client times out at 30s

export type AutumnRunResult = {
  taskId: string;
  rows: AutumnRow[];
  creditsUsed: number;
};

export type AutumnProgress = {
  taskId: string;
  // Autumn's one-word stage, such as "researching".
  stage: string | null;
  // Every row so far. Autumn can drop or rewrite rows mid-run, so this
  // replaces the previous list; it is not new rows only.
  rows: AutumnRow[];
  creditsUsed: number;
};

export async function* streamAutumnTask(
  input: AutumnStartInput,
  signal: AbortSignal,
): AsyncGenerator<AutumnProgress, AutumnRunResult> {
  const { taskId } = await startStep(input);
  yield { taskId, stage: "starting", rows: [], creditsUsed: 0 };

  let rows: AutumnRow[] = [];
  let rowCount = 0;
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
      const finalRows = await rowsStep(taskId);
      return { taskId, rows: finalRows, creditsUsed: status.creditsUsed };
    }

    if (status.rows !== rowCount) {
      rows = await rowsStep(taskId);
      rowCount = status.rows;
    }
    yield { taskId, stage: status.message, rows, creditsUsed: status.creditsUsed };
  }
}

// What an Autumn tool yields while it works. The chat reads `stage` and
// `found`; a tool can add a `preview` of its own output, built from the rows
// so far (brand deals does, so the stage fills in live).
export type ResearchProgress<Preview = undefined> = {
  researching: true;
  stage: string | null;
  found: number;
  preview?: Preview;
};

export function researching(stage: string): ResearchProgress {
  return { researching: true, stage, found: 0 };
}

// Use with yield* in a tool body: yields progress after every check and
// evaluates to the finished run.
export async function* researchWithProgress<Preview = undefined>(
  input: AutumnStartInput,
  signal: AbortSignal,
  toPreview?: (rows: AutumnRow[]) => Preview,
): AsyncGenerator<ResearchProgress<Preview>, AutumnRunResult> {
  const stream = streamAutumnTask(input, signal);
  for (;;) {
    const next = await stream.next();
    if (next.done) {
      return next.value;
    }
    const progress: ResearchProgress<Preview> = {
      researching: true,
      stage: next.value.stage,
      found: next.value.rows.length,
    };
    if (toPreview && next.value.rows.length > 0) {
      progress.preview = toPreview(next.value.rows);
    }
    yield progress;
  }
}

// For callers that only want the end result.
export async function runAutumnTask(
  input: AutumnStartInput,
  signal: AbortSignal,
): Promise<AutumnRunResult> {
  const stream = streamAutumnTask(input, signal);
  for (;;) {
    const next = await stream.next();
    if (next.done) {
      return next.value;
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
  return { taskId: started.val.taskId };
}

async function stateStep(taskId: string) {
  "use step";
  const client = await autumn();
  const state = await client.getState(taskId, WAIT_SECONDS);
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
