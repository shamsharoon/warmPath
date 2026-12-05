import { AppError, type NotConnectedError } from "@/lib/errors";

export class AutumnError extends AppError {
  readonly apiCode: string | null;
  readonly retryable: boolean;

  constructor(
    cause: unknown,
    message = "Autumn could not finish the request.",
    details: { apiCode?: string | null; retryable?: boolean } = {},
    status = 502,
  ) {
    super(message, status, { cause });
    this.apiCode = details.apiCode ?? null;
    this.retryable = details.retryable ?? false;
  }
}

export class AutumnOutOfCreditsError extends AutumnError {
  constructor(cause: unknown) {
    super(
      cause,
      "Autumn is out of credits.",
      { apiCode: "out_of_credits", retryable: false },
      402,
    );
  }
}

export class AutumnRateLimitedError extends AutumnError {
  constructor(
    cause: unknown,
    readonly retryAfterSeconds: number,
  ) {
    super(
      cause,
      "Autumn is busy. Try again in a moment.",
      { apiCode: "rate_limited", retryable: true },
      429,
    );
  }
}

export type AutumnFailure = AutumnError | NotConnectedError;
