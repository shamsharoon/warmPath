export class AppError extends Error {
  constructor(
    message: string,
    readonly status: number,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

export class InputError extends AppError {
  constructor(cause: unknown, message = "Check your input and try again.") {
    super(message, 400, { cause });
  }
}

export class AuthError extends AppError {
  constructor(cause: unknown, message = "Sign-in failed.") {
    super(message, 401, { cause });
  }
}

export class NotConnectedError extends AppError {
  constructor(readonly service: string) {
    super(`${service} is not connected.`, 503);
  }
}

export class DBError extends AppError {
  constructor(cause: unknown, message = "The database could not finish the request.") {
    super(message, 500, { cause });
  }
}
