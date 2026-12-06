import { FatalError, RetryableError } from "eve/workflow";
import {
  AutumnError,
  AutumnRateLimitedError,
  type AutumnFailure,
} from "@/features/autumn/errors";
import type { AutumnRow, AutumnStartInput } from "@/features/autumn/types";
import { autumn } from "./autumn";

// Runs one Autumn task from start to rows, inside a workflow tool body.
//
// Each check reads Autumn's live event feed for a few seconds and comes back
// as soon as Autumn does something (a thought, a search, saved rows), so the
// tool can show it at once. Each check is a step, so replays reuse its
// result. If the feed fails, the check long-polls the task state instead.
//
// Rows are read whenever Autumn saves some. Once there are `enough`, or any
// at all after `settleMs` (default 45 seconds), the run stops Autumn and
// returns: the last row or two often take as long as the rest. Otherwise the task runs until Autumn finishes, the user cancels, or
// it hits the time cap (`maxMs`, default 90 seconds). At the cap the run
// stops Autumn and returns the rows found so far, so a stuck task can't
// hold the chat forever.

const FEED_WAIT_MS = 20_000;
const STATE_WAIT_SECONDS = 25; // the client times out at 30s
const ACTIVITY_LINES = 6;
// Without a count from the caller, stop at three quarters of the rows asked
// for: 4 of 5, 3 of 4, 8 of 10.
const ENOUGH_SHARE = 0.75;
// Past this the user is waiting too long; return what was found and let
// them ask for more.
const DEFAULT_MAX_MS = 90_000;
// After this long, one saved row is enough: Autumn often saves the first
// row early and the rest only at the very end (seen 2026-12-06: 1 row at
// 52s, 5 rows at 66s).
const DEFAULT_SETTLE_MS = 45_000;

export type AutumnRunResult = {
  taskId: string;
  rows: AutumnRow[];
  creditsUsed: number;
  // True when the run stopped Autumn early: enough rows, or the time cap.
  stoppedEarly: boolean;
  // True when the time cap stopped it. The rows may be incomplete.
  timedOut: boolean;
};

export type AutumnProgress = {
  taskId: string;
  startedAt: number;
  // The latest lines of what Autumn is doing, oldest first.
  activity: string[];
  // Every row so far. Autumn can drop or rewrite rows mid-run, so this
  // replaces the previous list; it is not new rows only.
  rows: AutumnRow[];
};

// `enough`: return once this many rows are saved (default: three quarters
// of targetCount). `isComplete`: which rows count toward `enough`; Autumn
// saves a row as soon as it starts filling it, so a fresh row can be
// nearly empty. `maxMs`: stop and return what was found after this long.
//
// There is no continue variant on purpose: once a run stops Autumn early,
// Autumn leaves a follow-up message queued forever (seen 2026-12-05). For
// "find more", start a new task that skips the earlier rows (readTaskRows).
export type AutumnRunSpec = {
  start: AutumnStartInput;
  enough?: number;
  isComplete?: (row: AutumnRow) => boolean;
  maxMs?: number;
  // After this long, return as soon as one complete row is saved.
  settleMs?: number;
};

function completeCount(rows: AutumnRow[], isComplete?: (row: AutumnRow) => boolean): number {
  if (!isComplete) {
    return rows.length;
  }
  let count = 0;
  for (const row of rows) {
    if (isComplete(row)) {
      count += 1;
    }
  }
  return count;
}

export async function* streamAutumnTask(
  spec: AutumnRunSpec,
  signal: AbortSignal,
): AsyncGenerator<AutumnProgress, AutumnRunResult> {
  const { taskId, startedAt } = await startStep(spec.start);
  const enough = spec.enough ?? Math.max(1, Math.ceil(spec.start.targetCount * ENOUGH_SHARE));
  const deadline = startedAt + (spec.maxMs ?? DEFAULT_MAX_MS);
  const settleAt = startedAt + (spec.settleMs ?? DEFAULT_SETTLE_MS);
  let rows: AutumnRow[] = [];

  const activity: string[] = ["Starting Autumn"];
  yield { taskId, startedAt, activity: [...activity], rows };

  let lastEventId: string | null = null;
  let savedRows = rows.length;
  for (;;) {
    if (signal.aborted) {
      await stopStep(taskId);
      throw new Error("Autumn research was cancelled.");
    }

    const check = await feedStep(taskId, lastEventId);
    const feed = check.read;
    let now = check.at;
    let turnEnded = false;
    if (feed === null) {
      // No live feed: fall back to waiting on the task state.
      const status = await stateStep(taskId, STATE_WAIT_SECONDS);
      now = status.at;
      turnEnded = status.done;
      if (status.rows !== savedRows) {
        savedRows = status.rows;
        rows = await rowsStep(taskId);
      }
    } else {
      lastEventId = feed.lastEventId;
      turnEnded = feed.done;
      for (const item of feed.activity) {
        if (activity[activity.length - 1] !== item.text) {
          activity.push(item.text);
        }
        if (item.kind === "saved" && item.rows !== savedRows) {
          savedRows = item.rows;
          rows = await rowsStep(taskId);
        }
      }
      while (activity.length > ACTIVITY_LINES) {
        activity.shift();
      }
    }

    if (turnEnded) {
      const status = await stateStep(taskId, STATE_WAIT_SECONDS);
      if (status.done) {
        if (status.state !== "completed") {
          throw new Error(
            `Autumn research ${status.state}: ${status.error ?? "no reason given"}.`,
          );
        }
        const finalRows = await rowsStep(taskId);
        return { taskId, rows: finalRows, creditsUsed: status.creditsUsed, stoppedEarly: false, timedOut: false };
      }
    }

    const complete = completeCount(rows, spec.isComplete);
    if (complete >= enough || (complete > 0 && now >= settleAt)) {
      await stopStep(taskId);
      const status = await stateStep(taskId, 0);
      return { taskId, rows, creditsUsed: status.creditsUsed, stoppedEarly: true, timedOut: false };
    }

    if (now >= deadline) {
      await stopStep(taskId);
      // Autumn may have saved rows since the last read.
      const finalRows = await rowsStep(taskId);
      const status = await stateStep(taskId, 0);
      return { taskId, rows: finalRows, creditsUsed: status.creditsUsed, stoppedEarly: true, timedOut: true };
    }

    yield { taskId, startedAt, activity: [...activity], rows };
  }
}

// What an Autumn tool yields while it works. The chat shows `activity`, a
// timer from `startedAt`, and `found`; `preview` is a short list of what was
// found so far (names and one detail), or a tool's own output shape.
export type ResearchProgress<Preview = PreviewItem[]> = {
  researching: true;
  startedAt: number | null;
  activity: string[];
  found: number;
  preview?: Preview;
};

export type PreviewItem = { title: string; detail: string | null };

export function researching(line: string): ResearchProgress {
  return { researching: true, startedAt: null, activity: [line], found: 0 };
}

// Use with yield* in a tool body: yields progress after every check and
// evaluates to the finished run.
export async function* researchWithProgress<Preview = PreviewItem[]>(
  spec: AutumnRunSpec,
  signal: AbortSignal,
  toPreview?: (rows: AutumnRow[]) => Preview,
): AsyncGenerator<ResearchProgress<Preview>, AutumnRunResult> {
  const stream = streamAutumnTask(spec, signal);
  for (;;) {
    const next = await stream.next();
    if (next.done) {
      return next.value;
    }
    const progress: ResearchProgress<Preview> = {
      researching: true,
      startedAt: next.value.startedAt,
      activity: next.value.activity,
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
  maxMs?: number,
): Promise<AutumnRunResult> {
  const stream = streamAutumnTask({ start: input, maxMs }, signal);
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
  // Clocks belong in steps: the workflow body must replay the same way.
  return { taskId: started.val.taskId, startedAt: Date.now() };
}

// `read` is null when the live feed can't be read; the caller then polls
// the state. `at` is the clock after the read, for the time cap.
async function feedStep(taskId: string, lastEventId: string | null) {
  "use step";
  const client = await autumn();
  const read = await client.readActivity(taskId, lastEventId, FEED_WAIT_MS);
  return { read: read.err ? null : read.val, at: Date.now() };
}

async function stateStep(taskId: string, waitSeconds: number) {
  "use step";
  const client = await autumn();
  const state = await client.getState(taskId, waitSeconds);
  if (state.err) {
    throw toStepError(state.val);
  }
  return { ...state.val, at: Date.now() };
}

// The rows of an earlier task, for "find more" searches that skip them.
export async function readTaskRows(taskId: string) {
  return rowsStep(taskId);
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

// A preview mapper for the chat: one line per row, from two columns.
export function previewColumns(titleColumn: string, detailColumn: string) {
  return (rows: AutumnRow[]): PreviewItem[] => {
    const items: PreviewItem[] = [];
    for (const row of rows) {
      const title = cellString(row, titleColumn);
      if (title === null) {
        continue;
      }
      items.push({ title, detail: cellString(row, detailColumn) });
    }
    return items;
  };
}

function cellString(row: AutumnRow, column: string): string | null {
  const value = row.cells[column];
  if (value === null || value === undefined) {
    return null;
  }
  const text = Array.isArray(value) ? value.join(", ") : String(value);
  return text.trim() === "" ? null : text.trim();
}
