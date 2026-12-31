import fs from 'node:fs/promises';
import JSZip from 'jszip';
import { err, ok, type Result } from '../../shared/errors';
import type {
  ArchiveApplyRequest,
  ArchiveExportRequest,
  ArchiveImportResult,
  ArchivePreview,
  ArchivePreviewItem,
  ArchivePreviewRequest,
  ChapterEntity,
  DetailEntity,
  FieldEntity,
  Tag,
} from '../../shared/types';
import { DatabaseManager } from '../db/databaseManager';
import { ensureChapterElaboration, rebuildDetailFtsRow } from '../db/schema';

const FORMAT_VERSION = 1;

interface ArchiveData {
  manifest: {
    formatVersion: number;
    exportedAt: string;
    databaseUuid: string;
    databaseName: string;
  };
  fields: FieldEntity[];
  chapters: ChapterEntity[];
  details: DetailEntity[];
  legacyDetails?: DetailEntity[];
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isEntity(value: unknown): value is FieldEntity {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.uuid === 'string' &&
    typeof row.name === 'string' &&
    typeof row.sortOrder === 'number' &&
    typeof row.createdAt === 'string' &&
    typeof row.updatedAt === 'string' &&
    Array.isArray(row.tags) &&
    row.tags.every((tag: unknown) => {
      if (!tag || typeof tag !== 'object') return false;
      const t = tag as Record<string, unknown>;
      return (
        typeof t.uuid === 'string' &&
        typeof t.name === 'string' &&
        typeof t.normalizedName === 'string' &&
        typeof t.createdAt === 'string' &&
        typeof t.updatedAt === 'string'
      );
    })
  );
}

export class ArchiveService {
  constructor(private readonly manager: DatabaseManager) {}

  async exportArchive(req: ArchiveExportRequest): Promise<Result<{ filePath: string }>> {
    if (req.password) return err('UNSUPPORTED', 'Password-protected archives are unavailable.');
    try {
      const meta = this.manager.getActiveConnection().getMetadata();
      const allFields = this.manager.fields().list();
      const allChapters = allFields.flatMap((field) =>
        this.manager.chapters().listByField(field.uuid),
      );
      const allDetails = allChapters.flatMap((chapter) =>
        this.manager.details().listByChapter(chapter.uuid),
      );
      const scope = req.scope;
      let fields = allFields;
      let chapters = allChapters;
      let details = allDetails;
      if (scope.kind === 'fields') {
        const ids = new Set(scope.fieldUuids);
        fields = fields.filter((f) => ids.has(f.uuid));
        chapters = chapters.filter((c) => ids.has(c.fieldUuid));
        const chapterIds = new Set(chapters.map((c) => c.uuid));
        details = details.filter((d) => chapterIds.has(d.chapterUuid));
      } else if (scope.kind === 'chapters') {
        const ids = new Set(scope.chapterUuids);
        chapters = chapters.filter((c) => ids.has(c.uuid));
        const fieldIds = new Set(chapters.map((c) => c.fieldUuid));
        fields = fields.filter((f) => fieldIds.has(f.uuid));
        details = details.filter((d) => ids.has(d.chapterUuid));
      } else if (scope.kind === 'details') {
        const ids = new Set(scope.detailUuids);
        details = details.filter((d) => ids.has(d.uuid));
        const chapterIds = new Set(details.map((d) => d.chapterUuid));
        chapters = chapters.filter((c) => chapterIds.has(c.uuid));
        const fieldIds = new Set(chapters.map((c) => c.fieldUuid));
        fields = fields.filter((f) => fieldIds.has(f.uuid));
      }
      const zip = new JSZip();
      zip.file(
        'manifest.json',
        JSON.stringify(
          {
            formatVersion: FORMAT_VERSION,
            exportedAt: new Date().toISOString(),
            databaseUuid: meta.uuid,
            databaseName: meta.name,
          },
          null,
          2,
        ),
      );
      zip.file('fields.json', JSON.stringify(fields, null, 2));
      zip.file('chapters.json', JSON.stringify(chapters, null, 2));
      zip.file(
        'details.json',
        JSON.stringify(
          details.map(({ content: _content, ...detail }) => detail),
          null,
          2,
        ),
      );
      for (const detail of details) zip.file(`details/${detail.uuid}.md`, detail.content);
      await fs.writeFile(
        req.outputPath,
        await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }),
      );
      return ok({ filePath: req.outputPath });
    } catch (error) {
      return err('IO_ERROR', `Could not export archive: ${message(error)}`);
    }
  }

  private async readArchive(filePath: string): Promise<ArchiveData> {
    const zip = await JSZip.loadAsync(await fs.readFile(filePath));
    const readJson = async (name: string): Promise<unknown> => {
      const file = zip.file(name);
      if (!file) throw new Error(`Missing ${name}.`);
      return JSON.parse(await file.async('string')) as unknown;
    };
    const manifest = (await readJson('manifest.json')) as ArchiveData['manifest'];
    if (!manifest || manifest.formatVersion !== FORMAT_VERSION)
      throw new Error('Unsupported archive version.');
    if (
      typeof manifest.exportedAt !== 'string' ||
      typeof manifest.databaseUuid !== 'string' ||
      typeof manifest.databaseName !== 'string'
    )
      throw new Error('Invalid archive manifest.');
    const fields = await readJson('fields.json');
    const chapters = await readJson('chapters.json');
    const rawDetails = await readJson('details.json');
    if (
      !Array.isArray(fields) ||
      !fields.every(isEntity) ||
      !Array.isArray(chapters) ||
      !chapters.every(
        (c: unknown) => isEntity(c) && typeof (c as ChapterEntity).fieldUuid === 'string',
      ) ||
      !Array.isArray(rawDetails) ||
      !rawDetails.every(
        (d: unknown) => isEntity(d) && typeof (d as DetailEntity).chapterUuid === 'string',
      )
    )
      throw new Error('Invalid archive entities.');
    const details: DetailEntity[] = [];
    for (const detail of rawDetails as DetailEntity[]) {
      const file = zip.file(`details/${detail.uuid}.md`);
      if (!file) throw new Error(`Missing document ${detail.uuid}.`);
      details.push({ ...detail, content: await file.async('string') });
    }
    const fieldIds = new Set(fields.map((f) => f.uuid));
    const chapterIds = new Set((chapters as ChapterEntity[]).map((c) => c.uuid));
    if (
      (chapters as ChapterEntity[]).some((c) => !fieldIds.has(c.fieldUuid)) ||
      details.some((d) => !chapterIds.has(d.chapterUuid))
    )
      throw new Error('Missing parent entity.');
    const normalizedChapters = (chapters as ChapterEntity[]).map((chapter) => ({
      ...chapter,
      tags: [...chapter.tags],
    }));
    const elaborations: DetailEntity[] = [];
    for (const chapter of normalizedChapters) {
      const entries = details
        .filter((detail) => detail.chapterUuid === chapter.uuid)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
      const first = entries[0];
      if (!first) continue;
      for (const tag of entries.flatMap((entry) => entry.tags)) {
        if (!chapter.tags.some((existing) => existing.normalizedName === tag.normalizedName))
          chapter.tags.push(tag);
      }
      elaborations.push({
        ...first,
        name: chapter.name,
        sortOrder: 0,
        tags: [],
        content:
          entries.length === 1
            ? first.content
            : entries.map((entry) => `## ${entry.name}\n\n${entry.content}`).join('\n\n'),
      });
    }
    return {
      manifest,
      fields,
      chapters: normalizedChapters,
      details: elaborations,
      legacyDetails: details,
    };
  }

  private preview(data: ArchiveData): ArchivePreview {
    const db = this.manager.getActiveConnection().db;
    const conflicts: string[] = [];
    const describe = (
      table: 'fields' | 'chapters' | 'details',
      rows: FieldEntity[],
    ): ArchivePreviewItem[] =>
      rows.map((row) => {
        const parentColumn =
          table === 'chapters' ? 'field_uuid' : table === 'details' ? 'chapter_uuid' : null;
        const existing = db
          .prepare(
            `SELECT updated_at AS updatedAt, ${parentColumn ?? 'NULL'} AS parentUuid FROM ${table} WHERE uuid = ?`,
          )
          .get(row.uuid) as { updatedAt: string; parentUuid: string | null } | undefined;
        const matchingChapter =
          table === 'details' && !existing
            ? (db
                .prepare(
                  'SELECT updated_at AS updatedAt, chapter_uuid AS parentUuid FROM details WHERE chapter_uuid = ?',
                )
                .get((row as DetailEntity).chapterUuid) as
                { updatedAt: string; parentUuid: string } | undefined)
            : undefined;
        const match = existing ?? matchingChapter;
        const parentUuid =
          table === 'chapters'
            ? (row as ChapterEntity).fieldUuid
            : table === 'details'
              ? (row as DetailEntity).chapterUuid
              : undefined;
        const conflict = Boolean(match && parentUuid && match.parentUuid !== parentUuid);
        const reason = 'The matching UUID belongs to a different parent.';
        if (conflict) conflicts.push(`${row.name}: ${reason}`);
        return {
          uuid: row.uuid,
          name: row.name,
          status: conflict
            ? 'conflict'
            : !match
              ? 'new'
              : match.updatedAt === row.updatedAt
                ? 'existing'
                : 'update',
          ...(parentUuid ? { parentUuid } : {}),
          ...(conflict ? { reason } : {}),
        };
      });
    return {
      formatVersion: FORMAT_VERSION,
      encrypted: false,
      sourceDatabaseUuid: data.manifest.databaseUuid,
      sourceDatabaseName: data.manifest.databaseName,
      exportedAt: data.manifest.exportedAt,
      counts: {
        fields: data.fields.length,
        chapters: data.chapters.length,
        details: data.details.length,
        tags: new Set(
          [...data.fields, ...data.chapters, ...data.details].flatMap((r) =>
            r.tags.map((t) => t.uuid),
          ),
        ).size,
      },
      items: {
        fields: describe('fields', data.fields),
        chapters: describe('chapters', data.chapters),
        details: describe('details', data.details),
      },
      conflicts,
      potentialDeletions: 0,
    };
  }

  async previewArchiveImport(req: ArchivePreviewRequest): Promise<Result<ArchivePreview>> {
    if (req.password) return err('UNSUPPORTED', 'Password-protected archives are unavailable.');
    try {
      return ok(this.preview(await this.readArchive(req.archivePath)));
    } catch (error) {
      return err('ARCHIVE_INVALID', `Could not preview archive: ${message(error)}`);
    }
  }

  async applyArchiveImport(req: ArchiveApplyRequest): Promise<Result<ArchiveImportResult>> {
    if (req.password) return err('UNSUPPORTED', 'Password-protected archives are unavailable.');
    try {
      const data = await this.readArchive(req.archivePath);
      const db = this.manager.getActiveConnection().db;
      const result: ArchiveImportResult = {
        appliedFields: 0,
        appliedChapters: 0,
        appliedDetails: 0,
        appliedTags: 0,
        skippedCount: 0,
        replacedCount: 0,
        mergedCount: 0,
      };
      db.transaction(() => {
        for (const detail of data.legacyDetails ?? []) {
          db.prepare(
            'INSERT OR IGNORE INTO legacy_detail_snapshots(uuid, snapshot_json) VALUES (?, ?)',
          ).run(detail.uuid, JSON.stringify(detail));
        }
        const apply = (kind: 'field' | 'chapter' | 'detail', rows: FieldEntity[]) => {
          const table = kind === 'field' ? 'fields' : kind === 'chapter' ? 'chapters' : 'details';
          const link =
            kind === 'field' ? 'field_tags' : kind === 'chapter' ? 'chapter_tags' : 'detail_tags';
          const linkColumn = `${kind}_uuid`;
          for (const original of rows) {
            let row = original;
            if (kind === 'detail') {
              const detail = row as DetailEntity;
              const byUuid = db
                .prepare('SELECT chapter_uuid AS chapterUuid FROM details WHERE uuid = ?')
                .get(detail.uuid) as { chapterUuid: string } | undefined;
              if (byUuid && byUuid.chapterUuid !== detail.chapterUuid)
                throw new Error('Elaboration belongs to another chapter.');
              const byChapter = db
                .prepare('SELECT uuid FROM details WHERE chapter_uuid = ?')
                .get(detail.chapterUuid) as { uuid: string } | undefined;
              if (byChapter) row = { ...detail, uuid: byChapter.uuid };
            }
            const existing = db
              .prepare(`SELECT updated_at AS updatedAt FROM ${table} WHERE uuid = ?`)
              .get(row.uuid) as { updatedAt: string } | undefined;
            if (
              existing &&
              (req.policy === 'skip' ||
                (req.policy === 'merge' && existing.updatedAt >= row.updatedAt))
            ) {
              result.skippedCount++;
              continue;
            }
            const columns = ['uuid', 'name', 'sort_order', 'created_at', 'updated_at'];
            const values: Array<string | number> = [
              row.uuid,
              row.name,
              row.sortOrder,
              row.createdAt,
              row.updatedAt,
            ];
            if (kind === 'chapter') {
              columns.push('field_uuid');
              values.push((row as ChapterEntity).fieldUuid);
            } else if (kind === 'detail') {
              columns.push('chapter_uuid', 'content');
              values.push((row as DetailEntity).chapterUuid, (row as DetailEntity).content);
            }
            const updates = columns
              .slice(1)
              .map((column) => `${column}=excluded.${column}`)
              .join(',');
            db.prepare(
              `INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})
              ON CONFLICT(uuid) DO UPDATE SET ${updates}`,
            ).run(...values);
            db.prepare(`DELETE FROM ${link} WHERE ${linkColumn} = ?`).run(row.uuid);
            for (const tag of row.tags as Tag[]) {
              const found = db
                .prepare('SELECT uuid FROM tags WHERE normalized_name = ? OR uuid = ?')
                .get(tag.normalizedName, tag.uuid) as { uuid: string } | undefined;
              const tagUuid = found?.uuid ?? tag.uuid;
              if (!found) {
                db.prepare(
                  'INSERT INTO tags(uuid,name,normalized_name,created_at,updated_at) VALUES (?,?,?,?,?)',
                ).run(tag.uuid, tag.name, tag.normalizedName, tag.createdAt, tag.updatedAt);
                result.appliedTags++;
              }
              db.prepare(`INSERT OR IGNORE INTO ${link}(${linkColumn},tag_uuid) VALUES (?,?)`).run(
                row.uuid,
                tagUuid,
              );
            }
            if (kind === 'detail') rebuildDetailFtsRow(db, row.uuid);
            if (existing) {
              if (req.policy === 'replace') result.replacedCount++;
              else result.mergedCount++;
            }
            if (kind === 'field') result.appliedFields++;
            else if (kind === 'chapter') result.appliedChapters++;
            else result.appliedDetails++;
          }
        };
        apply('field', data.fields);
        apply('chapter', data.chapters);
        apply('detail', data.details);
        for (const chapter of data.chapters) {
          ensureChapterElaboration(db, chapter.uuid);
          db.prepare(
            'UPDATE details SET name = (SELECT name FROM chapters WHERE uuid = ?) WHERE chapter_uuid = ?',
          ).run(chapter.uuid, chapter.uuid);
          const detail = db
            .prepare('SELECT uuid FROM details WHERE chapter_uuid = ?')
            .get(chapter.uuid) as { uuid: string };
          rebuildDetailFtsRow(db, detail.uuid);
        }
      })();
      return ok(result);
    } catch (error) {
      return err('ARCHIVE_INVALID', `Could not import archive: ${message(error)}`);
    }
  }
}
