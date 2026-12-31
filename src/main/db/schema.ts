import crypto from 'node:crypto';
import type BetterSqlite3 from 'better-sqlite3';
import { makeError, type AppError } from '../../shared/errors';

export const CURRENT_SCHEMA_VERSION = 2;

export class DbError extends Error {
  readonly appError: AppError;

  constructor(appError: AppError) {
    super(appError.message);
    this.name = 'DbError';
    this.appError = appError;
  }
}

export function dbError(
  code: AppError['code'],
  message: string,
  details?: Record<string, unknown>,
): DbError {
  return new DbError(makeError(code, message, details));
}

export function isDbError(value: unknown): value is DbError {
  return value instanceof DbError;
}

export function toAppError(value: unknown): AppError {
  if (isDbError(value)) {
    return value.appError;
  }
  if (value && typeof value === 'object' && 'appError' in value) {
    const maybe = (value as { appError?: unknown }).appError;
    if (
      maybe &&
      typeof maybe === 'object' &&
      'code' in maybe &&
      'message' in maybe &&
      typeof (maybe as { code: unknown }).code === 'string' &&
      typeof (maybe as { message: unknown }).message === 'string'
    ) {
      return maybe as AppError;
    }
  }
  if (value instanceof Error) {
    const msg = value.message || 'Unexpected database error.';
    const lower = msg.toLowerCase();
    if (lower.includes('sqlite') && lower.includes('locked')) {
      return makeError('DB_LOCKED', msg);
    }
    if (lower.includes('sql') || lower.includes('sqlite')) {
      return makeError('DB_INVALID', msg);
    }
    return makeError('INTERNAL_ERROR', msg);
  }
  return makeError('INTERNAL_ERROR', 'Unexpected database error.');
}

const CREATE_SCHEMA_MIGRATIONS_SQL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);
`;

const CREATE_DATABASE_META_SQL = `
CREATE TABLE IF NOT EXISTS database_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  uuid TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  schema_version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

const CREATE_APP_STATE_SQL = `
CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const CREATE_FIELDS_SQL = `
CREATE TABLE IF NOT EXISTS fields (
  uuid TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

const CREATE_CHAPTERS_SQL = `
CREATE TABLE IF NOT EXISTS chapters (
  uuid TEXT PRIMARY KEY,
  field_uuid TEXT NOT NULL REFERENCES fields(uuid) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

const CREATE_DETAILS_SQL = `
CREATE TABLE IF NOT EXISTS details (
  uuid TEXT PRIMARY KEY,
  chapter_uuid TEXT NOT NULL REFERENCES chapters(uuid) ON DELETE CASCADE,
  name TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

const CREATE_TAGS_SQL = `
CREATE TABLE IF NOT EXISTS tags (
  uuid TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

const CREATE_FIELD_TAGS_SQL = `
CREATE TABLE IF NOT EXISTS field_tags (
  field_uuid TEXT NOT NULL REFERENCES fields(uuid) ON DELETE CASCADE,
  tag_uuid TEXT NOT NULL REFERENCES tags(uuid) ON DELETE CASCADE,
  PRIMARY KEY (field_uuid, tag_uuid)
);
`;

const CREATE_CHAPTER_TAGS_SQL = `
CREATE TABLE IF NOT EXISTS chapter_tags (
  chapter_uuid TEXT NOT NULL REFERENCES chapters(uuid) ON DELETE CASCADE,
  tag_uuid TEXT NOT NULL REFERENCES tags(uuid) ON DELETE CASCADE,
  PRIMARY KEY (chapter_uuid, tag_uuid)
);
`;

const CREATE_DETAIL_TAGS_SQL = `
CREATE TABLE IF NOT EXISTS detail_tags (
  detail_uuid TEXT NOT NULL REFERENCES details(uuid) ON DELETE CASCADE,
  tag_uuid TEXT NOT NULL REFERENCES tags(uuid) ON DELETE CASCADE,
  PRIMARY KEY (detail_uuid, tag_uuid)
);
`;

const CREATE_DETAILS_FTS_SQL = `
CREATE VIRTUAL TABLE IF NOT EXISTS details_fts USING fts5(
  detail_uuid UNINDEXED,
  name,
  content,
  tags_text,
  tokenize='unicode61'
);
`;

const CREATE_INDEXES_SQL = [
  `CREATE INDEX IF NOT EXISTS idx_chapters_field_order ON chapters(field_uuid, sort_order, uuid);`,
  `CREATE INDEX IF NOT EXISTS idx_details_chapter_order ON details(chapter_uuid, sort_order, uuid);`,
  `CREATE INDEX IF NOT EXISTS idx_fields_order ON fields(sort_order, uuid);`,
  `CREATE INDEX IF NOT EXISTS idx_field_tags_tag ON field_tags(tag_uuid);`,
  `CREATE INDEX IF NOT EXISTS idx_chapter_tags_tag ON chapter_tags(tag_uuid);`,
  `CREATE INDEX IF NOT EXISTS idx_detail_tags_tag ON detail_tags(tag_uuid);`,
] as const;

function nowIso(): string {
  return new Date().toISOString();
}

function tableExists(db: BetterSqlite3.Database, name: string): boolean {
  const row = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(name) as { name?: string } | undefined;
  return Boolean(row?.name);
}

export function getSchemaVersionFromMeta(db: BetterSqlite3.Database): number | null {
  if (!tableExists(db, 'database_meta')) {
    return null;
  }
  const row = db
    .prepare(`SELECT schema_version AS schemaVersion FROM database_meta WHERE id = 1`)
    .get() as { schemaVersion?: number } | undefined;
  if (!row || typeof row.schemaVersion !== 'number') {
    return null;
  }
  return row.schemaVersion;
}

export function deleteDetailFtsRow(db: BetterSqlite3.Database, detailUuid: string): void {
  db.prepare(`DELETE FROM details_fts WHERE detail_uuid = ?`).run(detailUuid);
}

export function rebuildDetailFtsRow(db: BetterSqlite3.Database, detailUuid: string): void {
  const detail = db
    .prepare(`SELECT uuid, name, content FROM details WHERE uuid = ?`)
    .get(detailUuid) as { uuid: string; name: string; content: string } | undefined;

  deleteDetailFtsRow(db, detailUuid);
  if (!detail) {
    return;
  }

  const tagRows = db
    .prepare(
      `
      SELECT t.name AS name
      FROM detail_tags dt
      INNER JOIN tags t ON t.uuid = dt.tag_uuid
      WHERE dt.detail_uuid = ?
      ORDER BY t.name COLLATE NOCASE ASC, t.uuid ASC
      `,
    )
    .all(detailUuid) as Array<{ name: string }>;
  const tagsText = tagRows.map((r) => r.name).join(' ');

  db.prepare(
    `
    INSERT INTO details_fts(detail_uuid, name, content, tags_text)
    VALUES (?, ?, ?, ?)
    `,
  ).run(detail.uuid, detail.name, detail.content, tagsText);
}

export function rebuildAllFts(db: BetterSqlite3.Database): void {
  db.prepare(`DELETE FROM details_fts`).run();
  const rows = db.prepare(`SELECT uuid FROM details`).all() as Array<{ uuid: string }>;
  for (const row of rows) {
    rebuildDetailFtsRow(db, row.uuid);
  }
}

export function ensureChapterElaboration(db: BetterSqlite3.Database, chapterUuid: string): void {
  if (db.prepare('SELECT 1 FROM details WHERE chapter_uuid = ?').get(chapterUuid)) return;
  const chapter = db
    .prepare(
      'SELECT name, created_at AS createdAt, updated_at AS updatedAt FROM chapters WHERE uuid = ?',
    )
    .get(chapterUuid) as { name: string; createdAt: string; updatedAt: string } | undefined;
  if (!chapter) throw dbError('NOT_FOUND', 'Chapter not found.');
  const uuid = newUuid();
  db.prepare(
    `INSERT INTO details(uuid, chapter_uuid, name, content, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, '', 0, ?, ?)`,
  ).run(uuid, chapterUuid, chapter.name, chapter.createdAt, chapter.updatedAt);
  rebuildDetailFtsRow(db, uuid);
}

function applyMigrationV1(db: BetterSqlite3.Database): void {
  db.exec(CREATE_DATABASE_META_SQL);
  db.exec(CREATE_APP_STATE_SQL);
  db.exec(CREATE_FIELDS_SQL);
  db.exec(CREATE_CHAPTERS_SQL);
  db.exec(CREATE_DETAILS_SQL);
  db.exec(CREATE_TAGS_SQL);
  db.exec(CREATE_FIELD_TAGS_SQL);
  db.exec(CREATE_CHAPTER_TAGS_SQL);
  db.exec(CREATE_DETAIL_TAGS_SQL);
  db.exec(CREATE_DETAILS_FTS_SQL);
  for (const sql of CREATE_INDEXES_SQL) {
    db.exec(sql);
  }
}

function applyMigrationV2(db: BetterSqlite3.Database): void {
  // Keep the original records when converting older multi-detail chapters.
  db.exec(`CREATE TABLE IF NOT EXISTS legacy_detail_snapshots (
    uuid TEXT PRIMARY KEY, snapshot_json TEXT NOT NULL
  )`);
  const chapters = db
    .prepare('SELECT uuid, name, created_at AS createdAt, updated_at AS updatedAt FROM chapters')
    .all() as Array<{ uuid: string; name: string; createdAt: string; updatedAt: string }>;
  for (const chapter of chapters) {
    const details = db
      .prepare('SELECT * FROM details WHERE chapter_uuid = ? ORDER BY sort_order, created_at, uuid')
      .all(chapter.uuid) as Array<{ uuid: string; name: string; content: string }>;
    for (const detail of details) {
      const tags = db
        .prepare(
          `SELECT t.* FROM tags t JOIN detail_tags dt ON dt.tag_uuid = t.uuid
        WHERE dt.detail_uuid = ?`,
        )
        .all(detail.uuid);
      db.prepare(
        'INSERT OR IGNORE INTO legacy_detail_snapshots(uuid, snapshot_json) VALUES (?, ?)',
      ).run(detail.uuid, JSON.stringify({ ...detail, tags }));
      db.prepare(
        `INSERT OR IGNORE INTO chapter_tags(chapter_uuid, tag_uuid)
        SELECT ?, tag_uuid FROM detail_tags WHERE detail_uuid = ?`,
      ).run(chapter.uuid, detail.uuid);
      db.prepare('DELETE FROM detail_tags WHERE detail_uuid = ?').run(detail.uuid);
    }
    const first = details[0];
    if (!first) {
      db.prepare(
        `INSERT INTO details(uuid, chapter_uuid, name, content, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, '', 0, ?, ?)`,
      ).run(newUuid(), chapter.uuid, chapter.name, chapter.createdAt, chapter.updatedAt);
    } else {
      const content =
        details.length === 1
          ? first.content
          : details.map((detail) => `## ${detail.name}\n\n${detail.content}`).join('\n\n');
      db.prepare('UPDATE details SET name = ?, content = ?, sort_order = 0 WHERE uuid = ?').run(
        chapter.name,
        content,
        first.uuid,
      );
      for (const detail of details.slice(1)) {
        db.prepare('DELETE FROM details WHERE uuid = ?').run(detail.uuid);
      }
    }
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_details_one_per_chapter ON details(chapter_uuid)');
  rebuildAllFts(db);
}

interface Migration {
  version: number;
  apply: (db: BetterSqlite3.Database) => void;
}

const MIGRATIONS: Migration[] = [
  { version: 1, apply: applyMigrationV1 },
  { version: 2, apply: applyMigrationV2 },
];

export function runMigrations(db: BetterSqlite3.Database): void {
  db.exec(CREATE_SCHEMA_MIGRATIONS_SQL);

  const metaVersion = getSchemaVersionFromMeta(db);
  if (metaVersion !== null && metaVersion > CURRENT_SCHEMA_VERSION) {
    throw dbError(
      'DB_INCOMPATIBLE',
      `This knowledge base was created by a newer version of ePrompter (schema v${metaVersion}, supported v${CURRENT_SCHEMA_VERSION}).`,
      { schemaVersion: metaVersion, supportedVersion: CURRENT_SCHEMA_VERSION },
    );
  }

  const appliedRows = db
    .prepare(`SELECT version FROM schema_migrations ORDER BY version ASC`)
    .all() as Array<{
    version: number;
  }>;
  const applied = new Set<number>(appliedRows.map((r) => r.version));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) {
      continue;
    }
    const run = db.transaction(() => {
      migration.apply(db);
      db.prepare(`INSERT INTO schema_migrations(version, applied_at) VALUES (?, ?)`).run(
        migration.version,
        nowIso(),
      );
      // If database_meta exists, keep its schema_version in sync.
      if (tableExists(db, 'database_meta')) {
        db.prepare(`UPDATE database_meta SET schema_version = ?, updated_at = ? WHERE id = 1`).run(
          migration.version,
          nowIso(),
        );
      }
    });
    run();
  }

  // If the DB has a meta row but no migration rows (shouldn't happen), ensure meta is sane.
  const metaVersionAfter = getSchemaVersionFromMeta(db);
  if (metaVersionAfter !== null && metaVersionAfter < CURRENT_SCHEMA_VERSION) {
    // Should not occur because we applied migrations; defensive only.
    db.prepare(`UPDATE database_meta SET schema_version = ?, updated_at = ? WHERE id = 1`).run(
      CURRENT_SCHEMA_VERSION,
      nowIso(),
    );
  }

  // Ensure schema_migrations contains CURRENT_SCHEMA_VERSION when meta exists (fresh create path).
  if (tableExists(db, 'database_meta')) {
    const hasCurrent = db
      .prepare(`SELECT 1 AS one FROM schema_migrations WHERE version = ?`)
      .get(CURRENT_SCHEMA_VERSION) as { one?: number } | undefined;
    if (!hasCurrent) {
      db.prepare(`INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (?, ?)`).run(
        CURRENT_SCHEMA_VERSION,
        nowIso(),
      );
      db.prepare(`UPDATE database_meta SET schema_version = ? WHERE id = 1`).run(
        CURRENT_SCHEMA_VERSION,
      );
    }
  }
}

export function ensureMetaSchemaVersion(db: BetterSqlite3.Database): void {
  if (!tableExists(db, 'database_meta')) return;
  db.prepare(`UPDATE database_meta SET schema_version = ?, updated_at = ? WHERE id = 1`).run(
    CURRENT_SCHEMA_VERSION,
    nowIso(),
  );
}

export function newUuid(): string {
  return crypto.randomUUID();
}

export function now(): string {
  return new Date().toISOString();
}
