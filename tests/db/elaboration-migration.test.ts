import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createKnowledgeBaseFile, openKnowledgeBaseFile } from '../../src/main/db/connection';
import {
  ChapterRepository,
  DetailRepository,
  FieldRepository,
  TagRepository,
} from '../../src/main/db/repositories';

describe('chapter elaboration migration', () => {
  it('combines old details, preserves originals and moves tags to the chapter', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'elaboration-migration-'));
    const filePath = path.join(directory, 'legacy.kbase.db');
    const connection = createKnowledgeBaseFile(filePath, 'Legacy');
    try {
      const field = new FieldRepository(connection.db).create('Field');
      const chapters = new ChapterRepository(connection.db);
      const chapter = chapters.create(field.uuid, 'Chapter');
      const emptyChapter = chapters.create(field.uuid, 'Empty chapter');
      const detail = new DetailRepository(connection.db).listByChapter(chapter.uuid)[0]!;
      const tag = new TagRepository(connection.db).attach(
        'chapter',
        chapter.uuid,
        'Legacy tag',
      )[0]!;
      connection.db.exec('DROP INDEX idx_details_one_per_chapter');
      connection.db
        .prepare('UPDATE details SET name = ?, content = ? WHERE uuid = ?')
        .run('First note', 'First body', detail.uuid);
      connection.db
        .prepare(
          `INSERT INTO details(uuid, chapter_uuid, name, content, sort_order, created_at, updated_at)
        VALUES ('second-note', ?, 'Second note', 'Second body', 1, '2020', '2020')`,
        )
        .run(chapter.uuid);
      connection.db.prepare('DELETE FROM details WHERE chapter_uuid = ?').run(emptyChapter.uuid);
      connection.db
        .prepare('DELETE FROM chapter_tags WHERE chapter_uuid = ? AND tag_uuid = ?')
        .run(chapter.uuid, tag.uuid);
      connection.db
        .prepare('INSERT INTO detail_tags(detail_uuid, tag_uuid) VALUES (?, ?)')
        .run('second-note', tag.uuid);
      connection.db.prepare('DELETE FROM schema_migrations WHERE version = 2').run();
      connection.db.prepare('UPDATE database_meta SET schema_version = 1').run();
    } finally {
      connection.close();
    }
    const reopened = openKnowledgeBaseFile(filePath);
    try {
      const details = new DetailRepository(reopened.db);
      const chapterRows = reopened.db
        .prepare('SELECT uuid FROM chapters ORDER BY sort_order')
        .all() as Array<{ uuid: string }>;
      const combined = details.listByChapter(chapterRows[0]!.uuid);
      expect(combined).toHaveLength(1);
      expect(combined[0]?.content).toBe(
        '## First note\n\nFirst body\n\n## Second note\n\nSecond body',
      );
      expect(combined[0]?.tags).toEqual([]);
      expect(
        new TagRepository(reopened.db).getTagsForEntity('chapter', chapterRows[0]!.uuid)[0]?.name,
      ).toBe('Legacy tag');
      expect(details.listByChapter(chapterRows[1]!.uuid)[0]?.content).toBe('');
      const snapshot = reopened.db
        .prepare('SELECT snapshot_json FROM legacy_detail_snapshots WHERE uuid = ?')
        .get('second-note') as { snapshot_json: string };
      expect(JSON.parse(snapshot.snapshot_json).content).toBe('Second body');
      expect(() =>
        reopened.db
          .prepare(
            `INSERT INTO details(uuid, chapter_uuid, name, content, created_at, updated_at)
        VALUES ('extra', ?, 'Extra', '', '', '')`,
          )
          .run(chapterRows[0]!.uuid),
      ).toThrow();
    } finally {
      reopened.close();
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});
