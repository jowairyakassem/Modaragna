import type { ErrorCode } from '@modaragna/contracts';

/** An error that is safe to show to the caller. Anything else becomes a generic 500. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode | (string & {}),
    message?: string,
    public readonly details?: unknown,
  ) {
    super(message ?? code);
  }
}

export const notFound = (what = 'resource') => new HttpError(404, 'not_found', `${what} not found`);
export const forbidden = (message = 'You do not have access to this.') => new HttpError(403, 'forbidden', message);
export const conflict = (code: string, message: string, details?: unknown) => new HttpError(409, code, message, details);
export const badRequest = (code: string, message: string, details?: unknown) => new HttpError(400, code, message, details);
