export type AppErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'DB_NOT_OPEN'
  | 'DB_INVALID'
  | 'DB_INCOMPATIBLE'
  | 'DB_LOCKED'
  | 'ARCHIVE_INVALID'
  | 'ARCHIVE_VERSION_UNSUPPORTED'
  | 'ARCHIVE_PATH_TRAVERSAL'
  | 'ARCHIVE_LIMIT_EXCEEDED'
  | 'ENCRYPTION_BAD_PASSWORD'
  | 'ENCRYPTION_CORRUPT'
  | 'ENCRYPTION_VERSION_UNSUPPORTED'
  | 'BACKUP_FAILED'
  | 'IO_ERROR'
  | 'UNSUPPORTED'
  | 'INTERNAL_ERROR';

export interface AppError {
  code: AppErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: AppError };

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

export function err(
  code: AppErrorCode,
  message: string,
  details?: Record<string, unknown>,
): Result<never> {
  return { ok: false, error: { code, message, details } };
}

export function makeError(
  code: AppErrorCode,
  message: string,
  details?: Record<string, unknown>,
): AppError {
  return { code, message, details };
}

export function isAppError(value: unknown): value is AppError {
  return (
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    'message' in value &&
    typeof (value as Record<string, unknown>).code === 'string' &&
    typeof (value as Record<string, unknown>).message === 'string'
  );
}
