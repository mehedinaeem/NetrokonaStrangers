import type { ErrorRequestHandler } from 'express';
import type { ErrorCode } from '@nazrul-stranger/shared';
import type { Logger } from './logger.js';
export class AppError extends Error {
  constructor(
    public status: number,
    public code: ErrorCode,
  ) {
    super(code);
  }
}
export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, _req, res, _next) => {
    const status =
      error instanceof AppError
        ? error.status
        : typeof error === 'object' &&
            error !== null &&
            'status' in error &&
            [400, 413, 415].includes(Number(error.status))
          ? Number(error.status)
          : 500;
    const code =
      error instanceof AppError
        ? error.code
        : status < 500
          ? 'INVALID_INPUT'
          : 'INTERNAL_ERROR';
    if (status === 500) logger('error', 'request_failed');
    res.status(status).json({ error: code });
  };
}
