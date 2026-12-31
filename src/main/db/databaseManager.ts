import type { AppError, Result } from '../../shared/errors';
import { err, ok } from '../../shared/errors';
import type {
  DatabaseMetadata,
  DatabaseStateSnapshot,
  FieldEntity,
  LastSelection,
  Tag,
} from '../../shared/types';
import {
  createKnowledgeBaseFile,
  openKnowledgeBaseFile,
  type KnowledgeBaseConnection,
  isDbError,
  toAppError,
} from './connection';
import {
  ChapterRepository,
  DetailRepository,
  FieldRepository,
  SearchRepository,
  TagRepository,
} from './repositories';
import { dbError, newUuid, now } from './schema';

export interface DatabaseManagerOptions {
  onDatabaseOpened?: (meta: DatabaseMetadata) => void | Promise<void>;
}

const DEFAULT_SELECTION: LastSelection = {
  fieldUuid: null,
  chapterUuid: null,
  detailUuid: null,
};

function asAppError(error: unknown): AppError {
  return toAppError(error);
}

function isValidSelectionShape(value: unknown): value is LastSelection {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  const isNullOrString = (x: unknown) => x === null || typeof x === 'string';
  return (
    isNullOrString(v.fieldUuid) && isNullOrString(v.chapterUuid) && isNullOrString(v.detailUuid)
  );
}

export class DatabaseManager {
  private active: KnowledgeBaseConnection | null = null;
  private readonly options: DatabaseManagerOptions;

  constructor(options: DatabaseManagerOptions = {}) {
    this.options = options;
  }

  private requireActive(): KnowledgeBaseConnection {
    if (!this.active) {
      throw dbError('DB_NOT_OPEN', 'No knowledge base is currently open.');
    }
    return this.active;
  }

  getActiveConnection(): KnowledgeBaseConnection {
    return this.requireActive();
  }

  hasActive(): boolean {
    return this.active !== null;
  }

  private async emitOpened(meta: DatabaseMetadata): Promise<void> {
    const cb = this.options.onDatabaseOpened;
    if (!cb) return;
    try {
      await cb(meta);
    } catch {
      // Do not fail open/create if callback (e.g. recents/backup) fails.
    }
  }

  private readLastSelectionRaw(conn: KnowledgeBaseConnection): LastSelection {
    const row = conn.db
      .prepare(`SELECT value FROM app_state WHERE key = ?`)
      .get('last_selection') as { value: string } | undefined;
    if (!row) return { ...DEFAULT_SELECTION };
    try {
      const parsed = JSON.parse(row.value) as unknown;
      if (!isValidSelectionShape(parsed)) {
        return { ...DEFAULT_SELECTION };
      }
      return {
        fieldUuid: parsed.fieldUuid,
        chapterUuid: parsed.chapterUuid,
        detailUuid: parsed.detailUuid,
      };
    } catch {
      return { ...DEFAULT_SELECTION };
    }
  }

  private validateLastSelection(
    conn: KnowledgeBaseConnection,
    selection: LastSelection,
  ): LastSelection {
    let fieldUuid = selection.fieldUuid;
    let chapterUuid = selection.chapterUuid;
    let detailUuid = selection.detailUuid;

    if (fieldUuid) {
      const field = conn.db.prepare(`SELECT uuid FROM fields WHERE uuid = ?`).get(fieldUuid) as
        { uuid: string } | undefined;
      if (!field) {
        fieldUuid = null;
        chapterUuid = null;
        detailUuid = null;
      }
    } else {
      chapterUuid = null;
      detailUuid = null;
    }

    if (chapterUuid && fieldUuid) {
      const chapter = conn.db
        .prepare(`SELECT uuid, field_uuid AS fieldUuid FROM chapters WHERE uuid = ?`)
        .get(chapterUuid) as { uuid: string; fieldUuid: string } | undefined;
      if (!chapter || chapter.fieldUuid !== fieldUuid) {
        chapterUuid = null;
        detailUuid = null;
      }
    } else if (chapterUuid && !fieldUuid) {
      chapterUuid = null;
      detailUuid = null;
    }

    if (detailUuid && chapterUuid) {
      const detail = conn.db
        .prepare(`SELECT uuid, chapter_uuid AS chapterUuid FROM details WHERE uuid = ?`)
        .get(detailUuid) as { uuid: string; chapterUuid: string } | undefined;
      if (!detail || detail.chapterUuid !== chapterUuid) {
        detailUuid = null;
      }
    } else if (detailUuid && !chapterUuid) {
      detailUuid = null;
    }

    return { fieldUuid, chapterUuid, detailUuid };
  }

  private buildSnapshot(conn: KnowledgeBaseConnection): DatabaseStateSnapshot {
    const metadata = conn.getMetadata();
    const rawSelection = this.readLastSelectionRaw(conn);
    const lastSelection = this.validateLastSelection(conn, rawSelection);
    const fields = new FieldRepository(conn.db).list();
    const tags = new TagRepository(conn.db).listAll();
    return { metadata, lastSelection, fields, tags };
  }

  private persistLastSelection(conn: KnowledgeBaseConnection, selection: LastSelection): void {
    const validated = this.validateLastSelection(conn, selection);
    conn.db
      .prepare(
        `INSERT INTO app_state(key, value) VALUES ('last_selection', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(JSON.stringify(validated));
  }

  async create(
    filePath: string,
    name: string,
    description = '',
  ): Promise<Result<DatabaseStateSnapshot>> {
    let newConn: KnowledgeBaseConnection | null = null;
    try {
      // Create the new file first.
      newConn = createKnowledgeBaseFile(filePath, name, description);

      // Initialize default last_selection.
      this.persistLastSelection(newConn, { ...DEFAULT_SELECTION });

      // Swap active connection.
      const previous = this.active;
      this.active = newConn;
      if (previous) {
        previous.close();
      }

      const meta = newConn.getMetadata();
      await this.emitOpened(meta);
      return ok(this.buildSnapshot(newConn));
    } catch (error) {
      if (newConn && this.active !== newConn) {
        try {
          newConn.close();
        } catch {
          // ignore
        }
      }
      const appErr = asAppError(error);
      return err(appErr.code, appErr.message, appErr.details);
    }
  }

  async open(filePath: string): Promise<Result<DatabaseStateSnapshot>> {
    let newConn: KnowledgeBaseConnection | null = null;
    try {
      // Open & validate target BEFORE closing previous active DB.
      newConn = openKnowledgeBaseFile(filePath);

      // Validate (and normalize) last selection; do not fail open if stale.
      const raw = this.readLastSelectionRaw(newConn);
      const validated = this.validateLastSelection(newConn, raw);
      // Persist normalized selection so it's clean.
      newConn.db
        .prepare(
          `INSERT INTO app_state(key, value) VALUES ('last_selection', ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        )
        .run(JSON.stringify(validated));

      // Swap only after successful open.
      const previous = this.active;
      this.active = newConn;
      if (previous) {
        previous.close();
      }

      const meta = newConn.getMetadata();
      await this.emitOpened(meta);
      return ok(this.buildSnapshot(newConn));
    } catch (error) {
      // If we opened a new connection but failed before swapping, close it.
      if (newConn && this.active !== newConn) {
        try {
          newConn.close();
        } catch {
          // ignore
        }
      }
      const appErr = asAppError(error);
      return err(appErr.code, appErr.message, appErr.details);
    }
  }

  close(): Result<null> {
    try {
      if (this.active) {
        this.active.close();
        this.active = null;
      }
      return ok(null);
    } catch (error) {
      const appErr = asAppError(error);
      // Even on close error, drop the reference.
      this.active = null;
      return err(appErr.code, appErr.message, appErr.details);
    }
  }

  getActiveMetadata(): Result<DatabaseMetadata> {
    try {
      const conn = this.requireActive();
      return ok(conn.getMetadata());
    } catch (error) {
      const appErr = asAppError(error);
      return err(appErr.code, appErr.message, appErr.details);
    }
  }

  getSnapshot(): Result<DatabaseStateSnapshot> {
    try {
      const conn = this.requireActive();
      return ok(this.buildSnapshot(conn));
    } catch (error) {
      const appErr = asAppError(error);
      return err(appErr.code, appErr.message, appErr.details);
    }
  }

  updateMeta(name: string, description = ''): Result<DatabaseMetadata> {
    try {
      const conn = this.requireActive();
      const trimmedName = name.trim();
      if (trimmedName.length === 0) {
        return err('VALIDATION_ERROR', 'Database name must not be empty.');
      }
      const timestamp = now();
      conn.db
        .prepare(`UPDATE database_meta SET name = ?, description = ?, updated_at = ? WHERE id = 1`)
        .run(trimmedName, description.trim(), timestamp);
      return ok(conn.getMetadata());
    } catch (error) {
      const appErr = asAppError(error);
      return err(appErr.code, appErr.message, appErr.details);
    }
  }

  saveLastSelection(selection: LastSelection): Result<null> {
    try {
      const conn = this.requireActive();
      this.persistLastSelection(conn, selection);
      return ok(null);
    } catch (error) {
      const appErr = asAppError(error);
      return err(appErr.code, appErr.message, appErr.details);
    }
  }

  getLastSelection(): Result<LastSelection> {
    try {
      const conn = this.requireActive();
      const raw = this.readLastSelectionRaw(conn);
      return ok(this.validateLastSelection(conn, raw));
    } catch (error) {
      const appErr = asAppError(error);
      return err(appErr.code, appErr.message, appErr.details);
    }
  }

  fields(): FieldRepository {
    return new FieldRepository(this.requireActive().db);
  }

  chapters(): ChapterRepository {
    return new ChapterRepository(this.requireActive().db);
  }

  details(): DetailRepository {
    return new DetailRepository(this.requireActive().db);
  }

  tags(): TagRepository {
    return new TagRepository(this.requireActive().db);
  }

  search(): SearchRepository {
    const conn = this.requireActive();
    return new SearchRepository(conn.db, {
      getDatabaseMeta: () => {
        const meta = conn.getMetadata();
        return { uuid: meta.uuid, name: meta.name };
      },
    });
  }
}
