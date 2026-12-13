/** Stable error codes returned by every service. The web app maps them to translated text. */
export type ApiError = { error: { code: string; message: string; details?: unknown } };
export const ERROR_CODES = [
  'unauthenticated',
  'session_expired',
  'forbidden',
  'not_found',
  'validation_failed',
  'conflict',
  'account_locked',
  'invalid_credentials',
  'account_inactive',
  'rate_limited',
  'file_too_large',
  'unsupported_format',
  'room_clash',
  'instructor_clash',
  'confirmation_required',
  'internal_error',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
