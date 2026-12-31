import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type BetterSqlite3 from 'better-sqlite3';
import { makeError, type AppError } from '../../shared/errors';
import type { DatabaseMetadata } from '../../shared/types';
import {
  CURRENT_SCHEMA_VERSION,
  dbError,
  isDbError,
  runMigrations,
  toAppError,
  newUuid,
  now,
} from './schema';

export interface KnowledgeBaseConnection {
  db: BetterSqlite3.Database;
  filePath: string;
  getMetadata(): DatabaseMetadata;
  withTransaction<T>(fn: () => T): T;
  close(): void;
}

export { DbError, dbError, isDbError, toAppError } from './schema';

function applyPragmas(db: BetterSqlite3.Database): void {
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = NORMAL');
}

function assertNonEmptyFilePath(filePath: string): string {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw dbError('VALIDATION_ERROR', 'Database file path must not be empty.');
  }
  if (filePath.includes('\0')) {
    throw dbError('VALIDATION_ERROR', 'Database file path must not contain null bytes.');
  }
  return filePath;
}

function mapSqliteOpenError(filePath: string, error: unknown): never {
  if (isDbError(error)) {
    throw error;
  }
  const msg = error instanceof Error ? error.message : String(error);
  const lower = msg.toLowerCase();
  if (lower.includes('unable to open database file')) {
    throw dbError('IO_ERROR', `Could not open database file: ${filePath}`, {
      filePath,
      cause: msg,
    });
  }
  if (lower.includes('file is not a database') || lower.includes('not a database')) {
    throw dbError('DB_INVALID', 'The selected file is not a valid ePrompter knowledge base.', {
      filePath,
      cause: msg,
    });
  }
  if (lower.includes('database is locked')) {
    throw dbError('DB_LOCKED', 'The database file is locked by another process.', {
      filePath,
      cause: msg,
    });
  }
  throw dbError('DB_INVALID', 'The selected file could not be opened as a knowledge base.', {
    filePath,
    cause: msg,
  });
}

function ensureMetaRowExists(db: BetterSqlite3.Database, filePath: string): void {
  const table = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'database_meta'`)
    .get() as { name?: string } | undefined;
  if (!table?.name) {
    throw dbError('DB_INVALID', 'The selected file is not a valid ePrompter knowledge base.', {
      filePath,
      reason: 'missing_database_meta',
    });
  }
  const row = db.prepare(`SELECT id FROM database_meta WHERE id = 1`).get() as
    { id?: number } | undefined;
  if (!row || row.id !== 1) {
    throw dbError('DB_INVALID', 'The selected file is missing knowledge base metadata.', {
      filePath,
      reason: 'missing_meta_row',
    });
  }
}

function quickCheck(db: BetterSqlite3.Database, filePath: string): void {
  let row: { quick_check?: string } | undefined;
  try {
    row = db.prepare(`PRAGMA quick_check`).get() as { quick_check?: string } | undefined;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw dbError('DB_INVALID', 'The knowledge base failed integrity checks.', {
      filePath,
      cause: msg,
    });
  }
  if (!row || row.quick_check !== 'ok') {
    throw dbError('DB_INVALID', 'The knowledge base failed integrity checks.', {
      filePath,
      quickCheck: row?.quick_check ?? 'unknown',
    });
  }
}

function readMetadata(db: BetterSqlite3.Database, filePath: string): DatabaseMetadata {
  const row = db
    .prepare(
      `
      SELECT uuid, name, description, schema_version AS schemaVersion, created_at AS createdAt, updated_at AS updatedAt
      FROM database_meta
      WHERE id = 1
      `,
    )
    .get() as
    | {
        uuid: string;
        name: string;
        description: string;
        schemaVersion: number;
        createdAt: string;
        updatedAt: string;
      }
    | undefined;
  if (!row) {
    throw dbError('DB_INVALID', 'The selected file is missing knowledge base metadata.', {
      filePath,
    });
  }
  return {
    uuid: row.uuid,
    name: row.name,
    description: row.description ?? '',
    schemaVersion: row.schemaVersion,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    filePath,
  };
}

function makeConnection(db: BetterSqlite3.Database, filePath: string): KnowledgeBaseConnection {
  let closed = false;

  return {
    db,
    filePath,
    getMetadata(): DatabaseMetadata {
      if (closed) {
        throw dbError('DB_NOT_OPEN', 'The knowledge base is not open.');
      }
      return readMetadata(db, filePath);
    },
    withTransaction<T>(fn: () => T): T {
      if (closed) {
        throw dbError('DB_NOT_OPEN', 'The knowledge base is not open.');
      }
      return db.transaction(fn)();
    },
    close(): void {
      if (closed) {
        return;
      }
      closed = true;
      try {
        // Best-effort WAL checkpoint before closing.
        db.pragma('wal_checkpoint(TRUNCATE)');
      } catch {
        // ignore checkpoint errors on close
      }
      try {
        db.close();
      } catch {
        // ignore close errors (idempotent safety)
      }
    },
  };
}

export function createKnowledgeBaseFile(
  filePath: string,
  name: string,
  description = '',
): KnowledgeBaseConnection {
  const targetPath = assertNonEmptyFilePath(filePath);
  const trimmedName = name.trim();
  if (trimmedName.length === 0) {
    throw dbError('VALIDATION_ERROR', 'Database name must not be empty.');
  }

  const parent = path.dirname(targetPath);
  fs.mkdirSync(parent, { recursive: true });

  if (fs.existsSync(targetPath)) {
    const stat = fs.statSync(targetPath);
    if (!stat.isFile()) {
      throw dbError('CONFLICT', 'A non-file already exists at the selected path.', {
        filePath: targetPath,
      });
    }
    if (stat.size > 0) {
      throw dbError('CONFLICT', 'A file already exists at the selected path.', {
        filePath: targetPath,
      });
    }
    // empty file: remove it so SQLite creates a fresh DB
    fs.unlinkSync(targetPath);
  }

  let db: BetterSqlite3.Database | undefined;
  try {
    db = new Database(targetPath);
    applyPragmas(db);
    runMigrations(db);

    const timestamp = now();
    const metaUuid = newUuid();
    db.prepare(
      `
      INSERT INTO database_meta (id, uuid, name, description, schema_version, created_at, updated_at)
      VALUES (1, ?, ?, ?, ?, ?, ?)
      `,
    ).run(metaUuid, trimmedName, description.trim(), CURRENT_SCHEMA_VERSION, timestamp, timestamp);

    // Ensure migration record exists / meta schema version is synced.
    runMigrations(db);

    return makeConnection(db, targetPath);
  } catch (error) {
    if (db) {
      try {
        db.close();
      } catch {
        // ignore
      }
    }
    // Clean up a partially created file.
    try {
      if (fs.existsSync(targetPath)) {
        const stat = fs.statSync(targetPath);
        if (stat.isFile() && stat.size === 0) {
          fs.unlinkSync(targetPath);
        }
      }
    } catch {
      // ignore cleanup failure
    }
    if (isDbError(error)) {
      throw error;
    }
    const msg = error instanceof Error ? error.message : String(error);
    throw dbError('IO_ERROR', `Could not create the knowledge base: ${msg}`, {
      filePath: targetPath,
      cause: msg,
    });
  }
}

export function openKnowledgeBaseFile(filePath: string): KnowledgeBaseConnection {
  const targetPath = assertNonEmptyFilePath(filePath);

  if (!fs.existsSync(targetPath)) {
    throw dbError('NOT_FOUND', 'The selected knowledge base file was not found.', {
      filePath: targetPath,
    });
  }
  const stat = fs.statSync(targetPath);
  if (!stat.isFile()) {
    throw dbError('DB_INVALID', 'The selected path is not a file.', { filePath: targetPath });
  }

  let db: BetterSqlite3.Database | undefined;
  try {
    db = new Database(targetPath, { fileMustExist: true });
  } catch (error) {
    mapSqliteOpenError(targetPath, error);
  }

  try {
    applyPragmas(db);
    ensureMetaRowExists(db, targetPath);
    quickCheck(db, targetPath);
    runMigrations(db);
    // Re-read to ensure meta is consistent post-migration
    ensureMetaRowExists(db, targetPath);
    return makeConnection(db, targetPath);
  } catch (error) {
    try {
      db.close();
    } catch {
      // ignore
    }
    if (isDbError(error)) {
      throw error;
    }
    const appErr = toAppError(error);
    throw dbError(appErr.code, appErr.message, appErr.details);
  }
}
