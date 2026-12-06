import { Err, Ok, type Result } from "ts-results";
import { z } from "zod";
import { NotConnectedError } from "@/lib/errors";
import { serverEnv } from "@/lib/server-env";
import {
  AutumnError,
  AutumnOutOfCreditsError,
  AutumnRateLimitedError,
  type AutumnFailure,
} from "./errors";
import { toActivity, type AutumnActivity } from "./activity";
import { rawRowSchema, toAutumnRow } from "./rows";
import type {
  AutumnCredits,
  AutumnRow,
  AutumnRowsPage,
  AutumnStartInput,
  AutumnTaskState,
  AutumnTaskStatus,
} from "./types";

// Autumn is a people-research API. A task takes a prompt and a column
// schema, runs for minutes, and streams rows with a source URL per cell.
// Flow: startTask -> getState until done -> getRows. getState can wait
// (long-poll) for the next change instead of answering at once.
// continueTask adds columns to a finished task cheaply.

const BASE_URL = "https://api.autumn.ai";
const REQUEST_TIMEOUT_MS = 30_000;
const ROWS_PER_PAGE = 100;
const MAX_PAGES_PER_READ = 50;
const DEFAULT_RETRY_AFTER_SECONDS = 5;
// scout is Autumn's fast tier. Same 5-row task on 2026-12-05: scout 38s,
// magpie 47s, both 16 credits.
const VERSION = "scout";

export type AutumnClient = {
  startTask(
    input: AutumnStartInput,
  ): Promise<Result<{ taskId: string }, AutumnFailure>>;
  continueTask(
    taskId: string,
    message: string,
  ): Promise<Result<{ taskId: string }, AutumnFailure>>;
  // waitSeconds > 0: Autumn holds the request until the task changes or
  // the time runs out (max 50; keep it under REQUEST_TIMEOUT_MS).
  getState(
    taskId: string,
    waitSeconds?: number,
  ): Promise<Result<AutumnTaskStatus, AutumnFailure>>;
  getRows(
    taskId: string,
    cursor: string | null,
  ): Promise<Result<AutumnRowsPage, AutumnFailure>>;
  stopTask(taskId: string): Promise<Result<void, AutumnFailure>>;
  // Reads Autumn's live event feed after lastEventId (null: from the start)
  // for up to maxWaitMs. Returns soon after the first new activity, so a
  // caller can show it at once and call again.
  readActivity(
    taskId: string,
    lastEventId: string | null,
    maxWaitMs: number,
  ): Promise<Result<AutumnActivityRead, AutumnFailure>>;
  getCredits(): Promise<Result<AutumnCredits, AutumnFailure>>;
};

export type AutumnActivityRead = {
  activity: AutumnActivity[];
  lastEventId: string | null;
  // Autumn closed the feed: the turn ended.
  done: boolean;
};

// After the first new line, wait this long for more before returning, so a
// burst of events comes back as one read.
const ACTIVITY_SETTLE_MS = 800;

export function getAutumnClient(): Result<AutumnClient, NotConnectedError> {
  const apiKey = serverEnv.AUTUMN_API_KEY;
  if (apiKey === undefined) {
    return Err(new NotConnectedError("Autumn"));
  }

  return Ok(createAutumnClient(apiKey));
}

const STATE_NAMES: Record<string, AutumnTaskState> = {
  submitted: "queued",
  working: "working",
  "input-required": "needs_input",
  completed: "completed",
  failed: "failed",
  canceled: "canceled",
};

const taskSchema = z.looseObject({ task_id: z.string() });

const taskStateSchema = z.looseObject({
  state: z.string(),
  done: z.boolean(),
  message: z.string().nullish(),
  stage: z.string().nullish(),
  progress: z.looseObject({ rows: z.number().nullish() }).nullish(),
  credits_used: z.number().nullish(),
  error: z
    .looseObject({
      code: z.string().optional(),
      message: z.string().optional(),
    })
    .nullish(),
});

const outputSchema = z.looseObject({
  rows: z.array(rawRowSchema),
  offset: z.number().default(0),
  _next_cursor: z.string().nullish(),
});

const creditsSchema = z.looseObject({
  credits_remaining: z.number().nullish(),
  credits_used: z.number().nullish(),
  credits_total: z.number().nullish(),
});

const errorBodySchema = z.looseObject({
  error: z.string(),
  retryable: z.boolean().optional(),
  retry_after: z.number().nullish(),
});

function retryAfterSeconds(
  fromBody: number | null | undefined,
  header: string | null,
): number {
  if (fromBody !== null && fromBody !== undefined) {
    return fromBody;
  }
  const fromHeader = Number(header);
  if (header !== null && Number.isFinite(fromHeader)) {
    return fromHeader;
  }
  return DEFAULT_RETRY_AFTER_SECONDS;
}

function toFailure(
  status: number,
  body: unknown,
  retryAfterHeader: string | null,
): AutumnFailure {
  const parsed = errorBodySchema.safeParse(body);
  const apiCode = parsed.success ? parsed.data.error : null;
  const cause = { status, body };

  if (status === 401) {
    return new NotConnectedError("Autumn");
  }
  if (status === 402 || apiCode === "out_of_credits") {
    return new AutumnOutOfCreditsError(cause);
  }
  if (status === 429) {
    const fromBody = parsed.success ? parsed.data.retry_after : null;
    return new AutumnRateLimitedError(
      cause,
      retryAfterSeconds(fromBody, retryAfterHeader),
    );
  }

  const retryable = parsed.success ? (parsed.data.retryable ?? false) : false;
  return new AutumnError(cause, undefined, { apiCode, retryable });
}

// Autumn often sends no message while it works, only a one-word stage.
function toMessage(
  message: string | null | undefined,
  stage: string | null | undefined,
): string | null {
  for (const text of [message, stage]) {
    if (text) {
      return text;
    }
  }
  return null;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function createAutumnClient(apiKey: string): AutumnClient {
  async function request<Schema extends z.ZodType>(
    method: "GET" | "POST",
    path: string,
    body: unknown,
    schema: Schema,
  ): Promise<Result<z.infer<Schema>, AutumnFailure>> {
    const headers: Record<string, string> = { "X-API-Key": apiKey };
    const init: RequestInit = {
      method,
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }

    let status: number;
    let retryAfter: string | null;
    let text: string;
    try {
      const response = await fetch(`${BASE_URL}${path}`, init);
      status = response.status;
      retryAfter = response.headers.get("retry-after");
      text = await response.text();
    } catch (cause) {
      return Err(
        new AutumnError(cause, "Could not reach Autumn.", { retryable: true }),
      );
    }

    const json = parseJson(text);
    if (status < 200 || status >= 300) {
      return Err(toFailure(status, json, retryAfter));
    }

    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      return Err(
        new AutumnError(parsed.error, "Autumn sent a reply we could not read."),
      );
    }
    return Ok(parsed.data);
  }

  function taskPath(taskId: string, action: string) {
    return `/task/${encodeURIComponent(taskId)}/${action}`;
  }

  return {
    async startTask(input) {
      // The output goes inside `task`. clarify: false skips Autumn's
      // planning turn, so the columns come back exactly as asked.
      const started = await request(
        "POST",
        "/task/start",
        {
          task: {
            brief: input.prompt,
            output: {
              kind: "research",
              schema: input.schema,
              schema_order: input.schemaOrder,
              target_count: input.targetCount,
            },
          },
          clarify: false,
          version: VERSION,
        },
        taskSchema,
      );
      if (started.err) {
        return Err(started.val);
      }
      return Ok({ taskId: started.val.task_id });
    },

    async continueTask(taskId, message) {
      const continued = await request(
        "POST",
        taskPath(taskId, "continue"),
        { message },
        taskSchema,
      );
      if (continued.err) {
        return Err(continued.val);
      }
      return Ok({ taskId: continued.val.task_id });
    },

    async getState(taskId, waitSeconds = 0) {
      let path = taskPath(taskId, "state");
      if (waitSeconds > 0) {
        path = `${path}?wait=${waitSeconds}`;
      }
      const result = await request(
        "GET",
        path,
        undefined,
        taskStateSchema,
      );
      if (result.err) {
        return Err(result.val);
      }

      const state = STATE_NAMES[result.val.state];
      if (state === undefined) {
        return Err(
          new AutumnError(
            result.val.state,
            "Autumn sent a task state we do not know.",
          ),
        );
      }

      const failure = result.val.error ?? null;
      let error: string | null = null;
      if (failure !== null) {
        error = failure.message ?? failure.code ?? null;
      }

      return Ok({
        state,
        done: result.val.done,
        message: toMessage(result.val.message, result.val.stage),
        rows: result.val.progress?.rows ?? 0,
        creditsUsed: result.val.credits_used ?? 0,
        error,
        errorCode: failure?.code ?? null,
      });
    },

    async getRows(taskId, cursor) {
      const rows: AutumnRow[] = [];
      let nextCursor = cursor ?? "0";

      for (let page = 0; page < MAX_PAGES_PER_READ; page += 1) {
        const query = new URLSearchParams({
          limit: String(ROWS_PER_PAGE),
          cursor: nextCursor,
        });
        const result = await request(
          "GET",
          `${taskPath(taskId, "output")}?${query.toString()}`,
          undefined,
          outputSchema,
        );
        if (result.err) {
          return Err(result.val);
        }

        let position = result.val.offset;
        for (const raw of result.val.rows) {
          rows.push(toAutumnRow(raw, position));
          position += 1;
        }

        // The cursor is a row offset, and the last page carries none.
        // Returning the offset after the last row lets a later call resume.
        nextCursor = String(position);
        const more = result.val._next_cursor ?? null;
        if (more === null) {
          break;
        }
        nextCursor = more;
      }

      return Ok({ rows, nextCursor });
    },

    async stopTask(taskId) {
      const stopped = await request(
        "POST",
        taskPath(taskId, "stop"),
        undefined,
        z.unknown(),
      );
      if (stopped.err) {
        return Err(stopped.val);
      }
      return Ok.EMPTY;
    },

    async readActivity(taskId, lastEventId, maxWaitMs) {
      const controller = new AbortController();
      const headers: Record<string, string> = {
        "X-API-Key": apiKey,
        Accept: "text/event-stream",
      };
      if (lastEventId !== null) {
        headers["Last-Event-ID"] = lastEventId;
      }

      const activity: AutumnActivity[] = [];
      let latestId = lastEventId;
      let done = false;
      let deadline = Date.now() + maxWaitMs;
      let timer: ReturnType<typeof setTimeout> | undefined;

      try {
        const response = await fetch(
          `${BASE_URL}${taskPath(taskId, "stream")}?verbose=1`,
          { headers, signal: controller.signal },
        );
        if (!response.ok || response.body === null) {
          const text = await response.text();
          return Err(toFailure(response.status, parseJson(text), response.headers.get("retry-after")));
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let event = "";
        let id: string | null = null;

        for (;;) {
          const left = deadline - Date.now();
          if (left <= 0) {
            break;
          }
          const timeout = new Promise<"timeout">((resolve) => {
            timer = setTimeout(() => resolve("timeout"), left);
          });
          const next = await Promise.race([reader.read(), timeout]);
          clearTimeout(timer);
          if (next === "timeout") {
            break;
          }
          if (next.done) {
            done = true;
            break;
          }

          buffer += decoder.decode(next.value, { stream: true });
          let newline = buffer.indexOf("\n");
          while (newline !== -1) {
            const line = buffer.slice(0, newline).replace(/\r$/, "");
            buffer = buffer.slice(newline + 1);
            newline = buffer.indexOf("\n");

            if (line.startsWith("id:")) {
              id = line.slice(3).trim();
            } else if (line.startsWith("event:")) {
              event = line.slice(6).trim();
            } else if (line.startsWith("data:")) {
              if (event === "done") {
                done = true;
              }
              const data = parseJson(line.slice(5));
              if (data !== null && typeof data === "object") {
                const item = toActivity(event, data as Record<string, unknown>);
                if (item !== null) {
                  activity.push(item);
                  deadline = Math.min(deadline, Date.now() + ACTIVITY_SETTLE_MS);
                }
              }
            } else if (line === "") {
              // End of one event: it is now safe to resume after it.
              if (id !== null) {
                latestId = id;
              }
              event = "";
              id = null;
            }
          }
          if (done) {
            break;
          }
        }
      } catch (cause) {
        return Err(new AutumnError(cause, "Could not read Autumn's live feed.", { retryable: true }));
      } finally {
        clearTimeout(timer);
        controller.abort();
      }

      return Ok({ activity, lastEventId: latestId, done });
    },

    async getCredits() {
      const credits = await request("GET", "/credits", undefined, creditsSchema);
      if (credits.err) {
        return Err(credits.val);
      }
      return Ok({
        remaining: credits.val.credits_remaining ?? null,
        used: credits.val.credits_used ?? 0,
        total: credits.val.credits_total ?? null,
      });
    },
  };
}
