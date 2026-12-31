import type BetterSqlite3 from 'better-sqlite3';
import { cleanTagDisplayName, normalizeTagName } from '../../shared/tags';
import type {
  ChapterEntity,
  DeleteSummary,
  DetailEntity,
  EntityKind,
  FieldEntity,
  SearchResult,
  Tag,
} from '../../shared/types';
import {
  dbError,
  deleteDetailFtsRow,
  ensureChapterElaboration,
  newUuid,
  now,
  rebuildDetailFtsRow,
} from './schema';

type Db = BetterSqlite3.Database;

interface TagRow {
  uuid: string;
  name: string;
  normalizedName: string;
  createdAt: string;
  updatedAt: string;
  usageCount?: number;
}

interface FieldRow {
  uuid: string;
  name: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

interface ChapterRow {
  uuid: string;
  fieldUuid: string;
  name: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

interface DetailRow {
  uuid: string;
  chapterUuid: string;
  name: string;
  content: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

function mapTag(row: TagRow): Tag {
  return {
    uuid: row.uuid,
    name: row.name,
    normalizedName: row.normalizedName,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.usageCount !== undefined ? { usageCount: row.usageCount } : {}),
  };
}

function getTagsForField(db: Db, fieldUuid: string): Tag[] {
  const rows = db
    .prepare(
      `
      SELECT t.uuid, t.name, t.normalized_name AS normalizedName, t.created_at AS createdAt, t.updated_at AS updatedAt
      FROM field_tags ft
      INNER JOIN tags t ON t.uuid = ft.tag_uuid
      WHERE ft.field_uuid = ?
      ORDER BY t.name COLLATE NOCASE ASC, t.uuid ASC
      `,
    )
    .all(fieldUuid) as TagRow[];
  return rows.map(mapTag);
}

function getTagsForChapter(db: Db, chapterUuid: string): Tag[] {
  const rows = db
    .prepare(
      `
      SELECT t.uuid, t.name, t.normalized_name AS normalizedName, t.created_at AS createdAt, t.updated_at AS updatedAt
      FROM chapter_tags ct
      INNER JOIN tags t ON t.uuid = ct.tag_uuid
      WHERE ct.chapter_uuid = ?
      ORDER BY t.name COLLATE NOCASE ASC, t.uuid ASC
      `,
    )
    .all(chapterUuid) as TagRow[];
  return rows.map(mapTag);
}

function getTagsForDetail(db: Db, detailUuid: string): Tag[] {
  const rows = db
    .prepare(
      `
      SELECT t.uuid, t.name, t.normalized_name AS normalizedName, t.created_at AS createdAt, t.updated_at AS updatedAt
      FROM detail_tags dt
      INNER JOIN tags t ON t.uuid = dt.tag_uuid
      WHERE dt.detail_uuid = ?
      ORDER BY t.name COLLATE NOCASE ASC, t.uuid ASC
      `,
    )
    .all(detailUuid) as TagRow[];
  return rows.map(mapTag);
}

function getTagsForEntity(db: Db, entityKind: EntityKind, entityUuid: string): Tag[] {
  if (entityKind === 'field') return getTagsForField(db, entityUuid);
  if (entityKind === 'chapter') return getTagsForChapter(db, entityUuid);
  return getTagsForDetail(db, entityUuid);
}

function ensureFieldExists(db: Db, fieldUuid: string): FieldRow {
  const row = db
    .prepare(
      `SELECT uuid, name, sort_order AS sortOrder, created_at AS createdAt, updated_at AS updatedAt FROM fields WHERE uuid = ?`,
    )
    .get(fieldUuid) as FieldRow | undefined;
  if (!row) {
    throw dbError('NOT_FOUND', 'The requested field was not found.', {
      entityKind: 'field',
      uuid: fieldUuid,
    });
  }
  return row;
}

function ensureChapterExists(db: Db, chapterUuid: string): ChapterRow {
  const row = db
    .prepare(
      `SELECT uuid, field_uuid AS fieldUuid, name, sort_order AS sortOrder, created_at AS createdAt, updated_at AS updatedAt FROM chapters WHERE uuid = ?`,
    )
    .get(chapterUuid) as ChapterRow | undefined;
  if (!row) {
    throw dbError('NOT_FOUND', 'The requested chapter was not found.', {
      entityKind: 'chapter',
      uuid: chapterUuid,
    });
  }
  return row;
}

function ensureDetailExists(db: Db, detailUuid: string): DetailRow {
  const row = db
    .prepare(
      `SELECT uuid, chapter_uuid AS chapterUuid, name, content, sort_order AS sortOrder, created_at AS createdAt, updated_at AS updatedAt FROM details WHERE uuid = ?`,
    )
    .get(detailUuid) as DetailRow | undefined;
  if (!row) {
    throw dbError('NOT_FOUND', 'The requested detail was not found.', {
      entityKind: 'detail',
      uuid: detailUuid,
    });
  }
  return row;
}

function ensureEntityExists(db: Db, entityKind: EntityKind, entityUuid: string): void {
  if (entityKind === 'field') {
    ensureFieldExists(db, entityUuid);
    return;
  }
  if (entityKind === 'chapter') {
    ensureChapterExists(db, entityUuid);
    return;
  }
  ensureDetailExists(db, entityUuid);
}

function nextSortOrder(
  db: Db,
  table: 'fields' | 'chapters' | 'details',
  scopeColumn?: string,
  scopeValue?: string,
): number {
  let row: { maxSort: number | null } | undefined;
  if (scopeColumn && scopeValue !== undefined) {
    row = db
      .prepare(`SELECT MAX(sort_order) AS maxSort FROM ${table} WHERE ${scopeColumn} = ?`)
      .get(scopeValue) as { maxSort: number | null } | undefined;
  } else {
    row = db.prepare(`SELECT MAX(sort_order) AS maxSort FROM ${table}`).get() as
      { maxSort: number | null } | undefined;
  }
  const maxSort = row?.maxSort;
  return (typeof maxSort === 'number' ? maxSort : -1) + 1;
}

function assertNonEmptyName(name: string, label: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    throw dbError('VALIDATION_ERROR', `${label} name must not be empty.`);
  }
  return trimmed;
}

export class FieldRepository {
  constructor(private readonly db: Db) {}

  list(): FieldEntity[] {
    const rows = this.db
      .prepare(
        `SELECT uuid, name, sort_order AS sortOrder, created_at AS createdAt, updated_at AS updatedAt
         FROM fields
         ORDER BY sort_order ASC, created_at ASC, uuid ASC`,
      )
      .all() as FieldRow[];
    return rows.map((row) => ({ ...row, tags: getTagsForField(this.db, row.uuid) }));
  }

  getByUuid(uuid: string): FieldEntity | null {
    const row = this.db
      .prepare(
        `SELECT uuid, name, sort_order AS sortOrder, created_at AS createdAt, updated_at AS updatedAt
         FROM fields WHERE uuid = ?`,
      )
      .get(uuid) as FieldRow | undefined;
    if (!row) return null;
    return { ...row, tags: getTagsForField(this.db, row.uuid) };
  }

  create(name: string): FieldEntity {
    const trimmed = assertNonEmptyName(name, 'Field');
    const timestamp = now();
    const entity: FieldRow = {
      uuid: newUuid(),
      name: trimmed,
      sortOrder: nextSortOrder(this.db, 'fields'),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.db
      .prepare(
        `INSERT INTO fields(uuid, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(entity.uuid, entity.name, entity.sortOrder, entity.createdAt, entity.updatedAt);
    return { ...entity, tags: [] };
  }

  rename(uuid: string, name: string): FieldEntity {
    const trimmed = assertNonEmptyName(name, 'Field');
    const existing = ensureFieldExists(this.db, uuid);
    const timestamp = now();
    this.db
      .prepare(`UPDATE fields SET name = ?, updated_at = ? WHERE uuid = ?`)
      .run(trimmed, timestamp, uuid);
    return {
      ...existing,
      name: trimmed,
      updatedAt: timestamp,
      tags: getTagsForField(this.db, uuid),
    };
  }

  getDeleteSummary(uuid: string): DeleteSummary {
    const field = ensureFieldExists(this.db, uuid);
    const chapterCount = this.db
      .prepare(`SELECT COUNT(*) AS count FROM chapters WHERE field_uuid = ?`)
      .get(uuid) as { count: number };
    const detailCount = this.db
      .prepare(
        `SELECT COUNT(*) AS count FROM details d
         INNER JOIN chapters c ON c.uuid = d.chapter_uuid
         WHERE c.field_uuid = ?`,
      )
      .get(uuid) as { count: number };
    return {
      entityKind: 'field',
      uuid: field.uuid,
      name: field.name,
      childChapters: chapterCount.count,
      childDetails: detailCount.count,
    };
  }

  delete(uuid: string): void {
    ensureFieldExists(this.db, uuid);
    const detailRows = this.db
      .prepare(
        `SELECT d.uuid AS uuid
         FROM details d
         INNER JOIN chapters c ON c.uuid = d.chapter_uuid
         WHERE c.field_uuid = ?`,
      )
      .all(uuid) as Array<{ uuid: string }>;
    const run = this.db.transaction(() => {
      for (const row of detailRows) {
        deleteDetailFtsRow(this.db, row.uuid);
      }
      this.db.prepare(`DELETE FROM fields WHERE uuid = ?`).run(uuid);
    });
    run();
  }

  reorder(orderedUuids: string[]): void {
    const run = this.db.transaction(() => {
      const existing = this.db.prepare(`SELECT uuid FROM fields`).all() as Array<{ uuid: string }>;
      const existingSet = new Set(existing.map((r) => r.uuid));
      const seen = new Set<string>();
      for (const uuid of orderedUuids) {
        if (!existingSet.has(uuid)) {
          throw dbError('VALIDATION_ERROR', 'Reorder list contains an unknown field UUID.', {
            uuid,
          });
        }
        if (seen.has(uuid)) {
          throw dbError('VALIDATION_ERROR', 'Reorder list contains duplicate UUIDs.', { uuid });
        }
        seen.add(uuid);
      }
      // Only reorder the provided IDs (allow partial reorder) while keeping others stable after.
      const update = this.db.prepare(
        `UPDATE fields SET sort_order = ?, updated_at = ? WHERE uuid = ?`,
      );
      const timestamp = now();
      let order = 0;
      for (const uuid of orderedUuids) {
        update.run(order++, timestamp, uuid);
      }
      // Append any fields not mentioned, preserving their relative order.
      const remaining = existing
        .map((r) => r.uuid)
        .filter((uuid) => !seen.has(uuid))
        .sort((a, b) => a.localeCompare(b));
      // Better: preserve previous relative order for remaining
      if (remaining.length > 0) {
        const remainingRows = this.db
          .prepare(
            `SELECT uuid FROM fields WHERE uuid NOT IN (${orderedUuids.map(() => '?').join(',') || "''"})
             ORDER BY sort_order ASC, created_at ASC, uuid ASC`,
          )
          .all(...orderedUuids) as Array<{ uuid: string }>;
        for (const row of remainingRows) {
          update.run(order++, timestamp, row.uuid);
        }
      }
    });
    run();
  }
}

export class ChapterRepository {
  constructor(private readonly db: Db) {}

  listByField(fieldUuid: string): ChapterEntity[] {
    ensureFieldExists(this.db, fieldUuid);
    const rows = this.db
      .prepare(
        `SELECT uuid, field_uuid AS fieldUuid, name, sort_order AS sortOrder, created_at AS createdAt, updated_at AS updatedAt
         FROM chapters
         WHERE field_uuid = ?
         ORDER BY sort_order ASC, created_at ASC, uuid ASC`,
      )
      .all(fieldUuid) as ChapterRow[];
    return rows.map((row) => ({ ...row, tags: getTagsForChapter(this.db, row.uuid) }));
  }

  getByUuid(uuid: string): ChapterEntity | null {
    const row = this.db
      .prepare(
        `SELECT uuid, field_uuid AS fieldUuid, name, sort_order AS sortOrder, created_at AS createdAt, updated_at AS updatedAt
         FROM chapters WHERE uuid = ?`,
      )
      .get(uuid) as ChapterRow | undefined;
    if (!row) return null;
    return { ...row, tags: getTagsForChapter(this.db, row.uuid) };
  }

  create(fieldUuid: string, name: string): ChapterEntity {
    ensureFieldExists(this.db, fieldUuid);
    const trimmed = assertNonEmptyName(name, 'Chapter');
    const timestamp = now();
    const entity: ChapterRow = {
      uuid: newUuid(),
      fieldUuid,
      name: trimmed,
      sortOrder: nextSortOrder(this.db, 'chapters', 'field_uuid', fieldUuid),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO chapters(uuid, field_uuid, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          entity.uuid,
          entity.fieldUuid,
          entity.name,
          entity.sortOrder,
          entity.createdAt,
          entity.updatedAt,
        );
      ensureChapterElaboration(this.db, entity.uuid);
    })();
    return { ...entity, tags: [] };
  }

  rename(uuid: string, name: string): ChapterEntity {
    const trimmed = assertNonEmptyName(name, 'Chapter');
    const existing = ensureChapterExists(this.db, uuid);
    const timestamp = now();
    this.db.transaction(() => {
      this.db
        .prepare('UPDATE chapters SET name = ?, updated_at = ? WHERE uuid = ?')
        .run(trimmed, timestamp, uuid);
      const elaboration = this.db
        .prepare('SELECT uuid FROM details WHERE chapter_uuid = ?')
        .get(uuid) as { uuid: string } | undefined;
      if (elaboration) {
        this.db
          .prepare('UPDATE details SET name = ? WHERE uuid = ?')
          .run(trimmed, elaboration.uuid);
        rebuildDetailFtsRow(this.db, elaboration.uuid);
      }
    })();
    return {
      ...existing,
      name: trimmed,
      updatedAt: timestamp,
      tags: getTagsForChapter(this.db, uuid),
    };
  }

  getDeleteSummary(uuid: string): DeleteSummary {
    const chapter = ensureChapterExists(this.db, uuid);
    const detailCount = this.db
      .prepare(`SELECT COUNT(*) AS count FROM details WHERE chapter_uuid = ?`)
      .get(uuid) as { count: number };
    return {
      entityKind: 'chapter',
      uuid: chapter.uuid,
      name: chapter.name,
      childChapters: 0,
      childDetails: detailCount.count,
    };
  }

  delete(uuid: string): void {
    ensureChapterExists(this.db, uuid);
    const detailRows = this.db
      .prepare(`SELECT uuid FROM details WHERE chapter_uuid = ?`)
      .all(uuid) as Array<{
      uuid: string;
    }>;
    const run = this.db.transaction(() => {
      for (const row of detailRows) {
        deleteDetailFtsRow(this.db, row.uuid);
      }
      this.db.prepare(`DELETE FROM chapters WHERE uuid = ?`).run(uuid);
    });
    run();
  }

  reorder(fieldUuid: string, orderedUuids: string[]): void {
    ensureFieldExists(this.db, fieldUuid);
    const run = this.db.transaction(() => {
      const existing = this.db
        .prepare(
          `SELECT uuid FROM chapters WHERE field_uuid = ? ORDER BY sort_order ASC, created_at ASC, uuid ASC`,
        )
        .all(fieldUuid) as Array<{ uuid: string }>;
      const existingSet = new Set(existing.map((r) => r.uuid));
      const seen = new Set<string>();
      for (const uuid of orderedUuids) {
        if (!existingSet.has(uuid)) {
          throw dbError(
            'VALIDATION_ERROR',
            'Reorder list contains an unknown chapter UUID for this field.',
            { uuid, fieldUuid },
          );
        }
        if (seen.has(uuid)) {
          throw dbError('VALIDATION_ERROR', 'Reorder list contains duplicate UUIDs.', { uuid });
        }
        seen.add(uuid);
      }
      const update = this.db.prepare(
        `UPDATE chapters SET sort_order = ?, updated_at = ? WHERE uuid = ?`,
      );
      const timestamp = now();
      let order = 0;
      for (const uuid of orderedUuids) {
        update.run(order++, timestamp, uuid);
      }
      for (const row of existing) {
        if (!seen.has(row.uuid)) {
          update.run(order++, timestamp, row.uuid);
        }
      }
    });
    run();
  }
}

export class DetailRepository {
  constructor(private readonly db: Db) {}

  listByChapter(chapterUuid: string): DetailEntity[] {
    ensureChapterExists(this.db, chapterUuid);
    const rows = this.db
      .prepare(
        `SELECT uuid, chapter_uuid AS chapterUuid, name, content, sort_order AS sortOrder, created_at AS createdAt, updated_at AS updatedAt
         FROM details
         WHERE chapter_uuid = ?
         ORDER BY sort_order ASC, created_at ASC, uuid ASC`,
      )
      .all(chapterUuid) as DetailRow[];
    return rows.map((row) => ({ ...row, tags: getTagsForDetail(this.db, row.uuid) }));
  }

  getByUuid(uuid: string): DetailEntity | null {
    const row = this.db
      .prepare(
        `SELECT uuid, chapter_uuid AS chapterUuid, name, content, sort_order AS sortOrder, created_at AS createdAt, updated_at AS updatedAt
         FROM details WHERE uuid = ?`,
      )
      .get(uuid) as DetailRow | undefined;
    if (!row) return null;
    return { ...row, tags: getTagsForDetail(this.db, row.uuid) };
  }

  updateContent(uuid: string, content: string): DetailEntity {
    if (typeof content !== 'string') {
      throw dbError('VALIDATION_ERROR', 'Detail content must be a string.');
    }
    const existing = ensureDetailExists(this.db, uuid);
    const timestamp = now();
    const run = this.db.transaction(() => {
      this.db
        .prepare(`UPDATE details SET content = ?, updated_at = ? WHERE uuid = ?`)
        .run(content, timestamp, uuid);
      rebuildDetailFtsRow(this.db, uuid);
    });
    run();
    return { ...existing, content, updatedAt: timestamp, tags: getTagsForDetail(this.db, uuid) };
  }
}

function getTagByUuid(db: Db, uuid: string): TagRow | null {
  const row = db
    .prepare(
      `SELECT uuid, name, normalized_name AS normalizedName, created_at AS createdAt, updated_at AS updatedAt
       FROM tags WHERE uuid = ?`,
    )
    .get(uuid) as TagRow | undefined;
  return row ?? null;
}

function getTagByNormalizedName(db: Db, normalizedName: string): TagRow | null {
  const row = db
    .prepare(
      `SELECT uuid, name, normalized_name AS normalizedName, created_at AS createdAt, updated_at AS updatedAt
       FROM tags WHERE normalized_name = ?`,
    )
    .get(normalizedName) as TagRow | undefined;
  return row ?? null;
}

function entityTagTable(entityKind: EntityKind): { table: string; column: string } {
  if (entityKind === 'field') return { table: 'field_tags', column: 'field_uuid' };
  if (entityKind === 'chapter') return { table: 'chapter_tags', column: 'chapter_uuid' };
  return { table: 'detail_tags', column: 'detail_uuid' };
}

function listAllTagUsageCounts(db: Db): Map<string, number> {
  const rows = db
    .prepare(
      `
      SELECT tag_uuid AS tagUuid, COUNT(*) AS usageCount
      FROM (
        SELECT tag_uuid FROM field_tags
        UNION ALL
        SELECT tag_uuid FROM chapter_tags
        UNION ALL
        SELECT tag_uuid FROM detail_tags
      )
      GROUP BY tag_uuid
      `,
    )
    .all() as Array<{ tagUuid: string; usageCount: number }>;
  const map = new Map<string, number>();
  for (const row of rows) {
    map.set(row.tagUuid, row.usageCount);
  }
  return map;
}

export class TagRepository {
  constructor(private readonly db: Db) {}

  listAll(): Tag[] {
    const rows = this.db
      .prepare(
        `SELECT uuid, name, normalized_name AS normalizedName, created_at AS createdAt, updated_at AS updatedAt
         FROM tags
         ORDER BY name COLLATE NOCASE ASC, uuid ASC`,
      )
      .all() as TagRow[];
    const counts = listAllTagUsageCounts(this.db);
    return rows.map((row) => mapTag({ ...row, usageCount: counts.get(row.uuid) ?? 0 }));
  }

  getTagsForEntity(entityKind: EntityKind, entityUuid: string): Tag[] {
    ensureEntityExists(this.db, entityKind, entityUuid);
    return getTagsForEntity(this.db, entityKind, entityUuid);
  }

  attach(entityKind: EntityKind, entityUuid: string, tagName: string): Tag[] {
    if (entityKind === 'detail')
      throw dbError('VALIDATION_ERROR', 'Elaborations do not have tags.');
    const displayName = cleanTagDisplayName(tagName);
    if (displayName.length === 0) {
      throw dbError('VALIDATION_ERROR', 'Tag name must not be empty.');
    }
    const normalized = normalizeTagName(displayName);
    const { table, column } = entityTagTable(entityKind);

    const run = this.db.transaction(() => {
      ensureEntityExists(this.db, entityKind, entityUuid);

      let tag = getTagByNormalizedName(this.db, normalized);
      const timestamp = now();
      if (!tag) {
        const uuid = newUuid();
        try {
          this.db
            .prepare(
              `INSERT INTO tags(uuid, name, normalized_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
            )
            .run(uuid, displayName, normalized, timestamp, timestamp);
          tag = {
            uuid,
            name: displayName,
            normalizedName: normalized,
            createdAt: timestamp,
            updatedAt: timestamp,
          };
        } catch (error) {
          // Handle race / unique conflict by re-reading.
          const existing = getTagByNormalizedName(this.db, normalized);
          if (!existing) throw error;
          tag = existing;
        }
      }

      this.db
        .prepare(`INSERT OR IGNORE INTO ${table}(${column}, tag_uuid) VALUES (?, ?)`)
        .run(entityUuid, tag.uuid);

      return getTagsForEntity(this.db, entityKind, entityUuid);
    });

    return run();
  }

  detach(entityKind: EntityKind, entityUuid: string, tagUuid: string): Tag[] {
    if (entityKind === 'detail')
      throw dbError('VALIDATION_ERROR', 'Elaborations do not have tags.');
    const { table, column } = entityTagTable(entityKind);
    const run = this.db.transaction(() => {
      ensureEntityExists(this.db, entityKind, entityUuid);
      // idempotent: deleting a non-existing association is not an error
      this.db
        .prepare(`DELETE FROM ${table} WHERE ${column} = ? AND tag_uuid = ?`)
        .run(entityUuid, tagUuid);

      return getTagsForEntity(this.db, entityKind, entityUuid);
    });
    return run();
  }

  rename(tagUuid: string, newName: string): Tag {
    const displayName = cleanTagDisplayName(newName);
    if (displayName.length === 0) {
      throw dbError('VALIDATION_ERROR', 'Tag name must not be empty.');
    }
    const normalized = normalizeTagName(displayName);

    const run = this.db.transaction(() => {
      const existing = getTagByUuid(this.db, tagUuid);
      if (!existing) {
        throw dbError('NOT_FOUND', 'The requested tag was not found.', { tagUuid });
      }
      const conflict = getTagByNormalizedName(this.db, normalized);
      if (conflict && conflict.uuid !== tagUuid) {
        throw dbError('CONFLICT', 'A tag with this name already exists.', {
          tagUuid,
          conflictUuid: conflict.uuid,
          normalizedName: normalized,
        });
      }
      const timestamp = now();
      this.db
        .prepare(`UPDATE tags SET name = ?, normalized_name = ?, updated_at = ? WHERE uuid = ?`)
        .run(displayName, normalized, timestamp, tagUuid);

      // Update FTS for every detail using this tag.
      const detailRows = this.db
        .prepare(`SELECT detail_uuid AS detailUuid FROM detail_tags WHERE tag_uuid = ?`)
        .all(tagUuid) as Array<{ detailUuid: string }>;
      for (const row of detailRows) {
        rebuildDetailFtsRow(this.db, row.detailUuid);
      }

      const updated = getTagByUuid(this.db, tagUuid);
      if (!updated) {
        throw dbError('INTERNAL_ERROR', 'Tag disappeared after rename.', { tagUuid });
      }
      const counts = listAllTagUsageCounts(this.db);
      return mapTag({ ...updated, usageCount: counts.get(updated.uuid) ?? 0 });
    });
    return run();
  }

  delete(tagUuid: string): void {
    const run = this.db.transaction(() => {
      const existing = getTagByUuid(this.db, tagUuid);
      if (!existing) {
        // idempotent delete is nicer, but spec doesn't mandate; still safe
        return;
      }
      const detailRows = this.db
        .prepare(`SELECT detail_uuid AS detailUuid FROM detail_tags WHERE tag_uuid = ?`)
        .all(tagUuid) as Array<{ detailUuid: string }>;

      this.db.prepare(`DELETE FROM tags WHERE uuid = ?`).run(tagUuid);
      // join rows cascade; refresh affected details
      for (const row of detailRows) {
        rebuildDetailFtsRow(this.db, row.detailUuid);
      }
    });
    run();
  }
}

export interface SearchRepositoryOptions {
  getDatabaseMeta: () => { uuid: string; name: string };
}

function escapeFtsToken(token: string): string {
  // Double quotes inside token are escaped by doubling; wrap in quotes to make it a phrase/token literal.
  const escaped = token.replace(/"/g, '""');
  return `"${escaped}"`;
}

function buildFtsQuery(raw: string): string | null {
  const tokens = raw
    .trim()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return null;
  // Use implicit AND between quoted tokens. Each token is quoted so punctuation won't break syntax.
  return tokens.map(escapeFtsToken).join(' ');
}

function makeSnippet(source: string, query: string, maxLen = 160): string {
  const clean = source.replace(/\s+/g, ' ').trim();
  if (clean.length === 0) return '';
  const lower = clean.toLowerCase();
  const q = query.trim().toLowerCase();
  if (q.length === 0) {
    return clean.length <= maxLen ? clean : clean.slice(0, maxLen - 1) + '…';
  }
  const idx = lower.indexOf(q);
  if (idx < 0) {
    return clean.length <= maxLen ? clean : clean.slice(0, maxLen - 1) + '…';
  }
  const half = Math.floor((maxLen - q.length) / 2);
  const start = Math.max(0, idx - Math.max(20, half));
  const end = Math.min(clean.length, start + maxLen);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return prefix + clean.slice(start, end) + suffix;
}

export class SearchRepository {
  constructor(
    private readonly db: Db,
    private readonly options: SearchRepositoryOptions,
  ) {}

  searchGlobal(query: string, limit = 50): SearchResult[] {
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      return [];
    }
    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 200) : 50;
    const meta = this.options.getDatabaseMeta();

    const like = `%${trimmed.toLowerCase()}%`;

    // Collect detail matches via FTS when possible.
    const ftsDetailUuids = new Set<string>();
    const ftsQuery = buildFtsQuery(trimmed);
    if (ftsQuery) {
      try {
        const rows = this.db
          .prepare(
            `
            SELECT detail_uuid AS detailUuid
            FROM details_fts
            WHERE details_fts MATCH ?
            LIMIT ?
            `,
          )
          .all(ftsQuery, safeLimit * 5) as Array<{ detailUuid: string }>;
        for (const row of rows) {
          ftsDetailUuids.add(row.detailUuid);
        }
      } catch {
        // Invalid FTS query syntax or other FTS error — fall back to LIKE only.
      }
    }

    // LIKE fallback/union: search name, content, and tag names.
    const likeRows = this.db
      .prepare(
        `
        SELECT DISTINCT d.uuid AS detailUuid
        FROM details d
        INNER JOIN chapters c ON c.uuid = d.chapter_uuid
        INNER JOIN fields f ON f.uuid = c.field_uuid
        LEFT JOIN chapter_tags ct ON ct.chapter_uuid = c.uuid
        LEFT JOIN field_tags ft ON ft.field_uuid = f.uuid
        LEFT JOIN tags t ON t.uuid = ct.tag_uuid OR t.uuid = ft.tag_uuid
        WHERE lower(d.name) LIKE ?
           OR lower(d.content) LIKE ?
           OR lower(f.name) LIKE ?
           OR lower(COALESCE(t.name, '')) LIKE ?
        LIMIT ?
        `,
      )
      .all(like, like, like, like, safeLimit * 5) as Array<{ detailUuid: string }>;

    for (const row of likeRows) {
      ftsDetailUuids.add(row.detailUuid);
    }

    if (ftsDetailUuids.size === 0) {
      return [];
    }

    const uuids = Array.from(ftsDetailUuids);
    // Fetch detail context rows.
    const placeholders = uuids.map(() => '?').join(',');
    const contextRows = this.db
      .prepare(
        `
        SELECT
          d.uuid AS detailUuid,
          d.name AS detailName,
          d.content AS detailContent,
          c.uuid AS chapterUuid,
          c.name AS chapterName,
          f.uuid AS fieldUuid,
          f.name AS fieldName
        FROM details d
        INNER JOIN chapters c ON c.uuid = d.chapter_uuid
        INNER JOIN fields f ON f.uuid = c.field_uuid
        WHERE d.uuid IN (${placeholders})
        `,
      )
      .all(...uuids) as Array<{
      detailUuid: string;
      detailName: string;
      detailContent: string;
      chapterUuid: string;
      chapterName: string;
      fieldUuid: string;
      fieldName: string;
    }>;

    const contextById = new Map(contextRows.map((r) => [r.detailUuid, r]));

    const results: SearchResult[] = [];
    for (const detailUuid of uuids) {
      const row = contextById.get(detailUuid);
      if (!row) continue; // stale FTS row; ignore

      const tags = [
        ...getTagsForChapter(this.db, row.chapterUuid),
        ...getTagsForField(this.db, row.fieldUuid),
      ];
      const matchSources: Array<'name' | 'content' | 'tag'> = [];
      const lowerQuery = trimmed.toLowerCase();
      if (
        row.detailName.toLowerCase().includes(lowerQuery) ||
        row.fieldName.toLowerCase().includes(lowerQuery)
      ) {
        matchSources.push('name');
      }
      if (row.detailContent.toLowerCase().includes(lowerQuery)) {
        matchSources.push('content');
      }
      if (
        tags.some(
          (t) => t.name.toLowerCase().includes(lowerQuery) || t.normalizedName.includes(lowerQuery),
        )
      ) {
        matchSources.push('tag');
      }
      // If FTS matched but LIKE didn't find in our simple checks (e.g. tokenization differences),
      // still include it with a best-effort source.
      if (matchSources.length === 0) {
        // Default to content match if FTS found it.
        matchSources.push('content');
      }

      const snippetSource =
        matchSources.includes('content') && row.detailContent.toLowerCase().includes(lowerQuery)
          ? row.detailContent
          : matchSources.includes('name')
            ? row.detailName
            : row.detailContent || row.detailName;

      results.push({
        databaseUuid: meta.uuid,
        databaseName: meta.name,
        fieldUuid: row.fieldUuid,
        fieldName: row.fieldName,
        chapterUuid: row.chapterUuid,
        chapterName: row.chapterName,
        detailUuid: row.detailUuid,
        detailName: row.detailName,
        snippet: makeSnippet(snippetSource, trimmed),
        matchSources,
      });

      if (results.length >= safeLimit) break;
    }

    return results;
  }
}
