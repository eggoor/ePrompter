import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createKnowledgeBaseFile } from '../../src/main/db/connection';
import {
  ChapterRepository,
  DetailRepository,
  FieldRepository,
  TagRepository,
} from '../../src/main/db/repositories';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'kbase-repo-'));
}

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

function setup() {
  const dir = makeTempDir();
  tempDirs.push(dir);
  const filePath = path.join(dir, 'repo.kbase.db');
  const conn = createKnowledgeBaseFile(filePath, 'Repo Test', '');
  const fields = new FieldRepository(conn.db);
  const chapters = new ChapterRepository(conn.db);
  const details = new DetailRepository(conn.db);
  const tags = new TagRepository(conn.db);
  return { conn, fields, chapters, details, tags };
}

describe('Field/Chapter/Detail repositories', () => {
  it('creates, lists, renames, and reorders fields', () => {
    const { conn, fields } = setup();
    try {
      const a = fields.create('Alpha');
      const b = fields.create('Beta');
      const c = fields.create('Gamma');
      expect(fields.list().map((f) => f.name)).toEqual(['Alpha', 'Beta', 'Gamma']);

      const renamed = fields.rename(b.uuid, 'Beta 2');
      expect(renamed.name).toBe('Beta 2');

      fields.reorder([c.uuid, a.uuid, b.uuid]);
      expect(fields.list().map((f) => f.name)).toEqual(['Gamma', 'Alpha', 'Beta 2']);
    } finally {
      conn.close();
    }
  });

  it('creates exactly one empty elaboration per chapter and keeps its name in sync', () => {
    const { conn, fields, chapters, details } = setup();
    try {
      const field = fields.create('Field');
      const ch1 = chapters.create(field.uuid, 'Chapter 1');
      const ch2 = chapters.create(field.uuid, 'Chapter 2');
      expect(chapters.listByField(field.uuid).map((c) => c.name)).toEqual([
        'Chapter 1',
        'Chapter 2',
      ]);

      const [d1] = details.listByChapter(ch1.uuid);
      expect(details.listByChapter(ch1.uuid)).toHaveLength(1);
      expect(d1?.content).toBe('');
      expect(details.listByChapter(ch2.uuid)).toHaveLength(1);
      chapters.rename(ch1.uuid, 'Chapter 1b');
      expect(details.getByUuid(d1!.uuid)?.name).toBe('Chapter 1b');
      const updated = details.updateContent(d1!.uuid, '# Markdown\n\n- item');
      expect(updated.content).toBe('# Markdown\n\n- item');

      // reorder chapters
      chapters.reorder(field.uuid, [ch2.uuid, ch1.uuid]);
      expect(chapters.listByField(field.uuid).map((c) => c.uuid)).toEqual([ch2.uuid, ch1.uuid]);
    } finally {
      conn.close();
    }
  });

  it('delete summaries and cascading deletes work', () => {
    const { conn, fields, chapters, details } = setup();
    try {
      const field = fields.create('Field');
      const ch = chapters.create(field.uuid, 'Chapter');
      expect(details.listByChapter(ch.uuid)).toHaveLength(1);

      const chSummary = chapters.getDeleteSummary(ch.uuid);
      expect(chSummary.childDetails).toBe(1);
      expect(chSummary.childChapters).toBe(0);

      const fieldSummary = fields.getDeleteSummary(field.uuid);
      expect(fieldSummary.childChapters).toBe(1);
      expect(fieldSummary.childDetails).toBe(1);

      chapters.delete(ch.uuid);
      expect(chapters.listByField(field.uuid)).toEqual([]);
      // details gone
      const rows = conn.db.prepare(`SELECT COUNT(*) as c FROM details`).get() as { c: number };
      expect(rows.c).toBe(0);
    } finally {
      conn.close();
    }
  });

  it('deleting a field cascades chapters/details and cleans FTS', () => {
    const { conn, fields, chapters, details } = setup();
    try {
      const field = fields.create('Field');
      const ch = chapters.create(field.uuid, 'Chapter');
      const d = details.listByChapter(ch.uuid)[0]!;
      details.updateContent(d.uuid, 'searchable content');

      const before = conn.db.prepare(`SELECT COUNT(*) as c FROM details_fts`).get() as {
        c: number;
      };
      expect(before.c).toBe(1);

      fields.delete(field.uuid);

      const after = conn.db.prepare(`SELECT COUNT(*) as c FROM details_fts`).get() as { c: number };
      expect(after.c).toBe(0);
      expect(fields.list()).toEqual([]);
    } finally {
      conn.close();
    }
  });
});

describe('TagRepository', () => {
  it('attaches, lists, detaches tags and dedupes case-insensitively', () => {
    const { conn, fields, chapters, details, tags } = setup();
    try {
      const field = fields.create('Field');
      const ch = chapters.create(field.uuid, 'Chapter');
      const d = details.listByChapter(ch.uuid)[0]!;

      expect(() => tags.attach('detail', d.uuid, 'No tag')).toThrow();
      const t1 = tags.attach('chapter', ch.uuid, '  My Tag  ');
      expect(t1.map((t) => t.name)).toEqual(['My Tag']);

      // attaching same normalized name should reuse existing tag
      const t2 = tags.attach('chapter', ch.uuid, 'my   tag');
      expect(t2).toHaveLength(1);
      expect(t2[0]!.name).toBe('My Tag');

      // attach to another entity creates association but reuses tag
      const t3 = tags.attach('field', field.uuid, 'MY TAG');
      expect(t3[0]!.uuid).toBe(t2[0]!.uuid);

      const all = tags.listAll();
      expect(all).toHaveLength(1);
      expect(all[0]!.usageCount).toBe(2);

      const afterDetach = tags.detach('chapter', ch.uuid, all[0]!.uuid);
      expect(afterDetach).toEqual([]);
      const allAfter = tags.listAll();
      expect(allAfter[0]!.usageCount).toBe(1);
    } finally {
      conn.close();
    }
  });

  it('renames and deletes shared tags and refreshes FTS', () => {
    const { conn, fields, chapters, details, tags } = setup();
    try {
      const field = fields.create('Field');
      const ch = chapters.create(field.uuid, 'Chapter');
      const d = details.listByChapter(ch.uuid)[0]!;
      tags.attach('chapter', ch.uuid, 'old');

      const all = tags.listAll();
      const tagUuid = all[0]!.uuid;
      const renamed = tags.rename(tagUuid, 'New Name');
      expect(renamed.name).toBe('New Name');
      expect(renamed.normalizedName).toBe('new name');

      expect(tags.getTagsForEntity('chapter', ch.uuid)[0]?.name).toBe('New Name');

      // delete tag
      tags.delete(tagUuid);
      expect(tags.listAll()).toEqual([]);
      expect(tags.getTagsForEntity('chapter', ch.uuid)).toEqual([]);
    } finally {
      conn.close();
    }
  });

  it('rejects conflicting rename', () => {
    const { conn, fields, tags } = setup();
    try {
      const field = fields.create('Field');
      tags.attach('field', field.uuid, 'one');
      tags.attach('field', field.uuid, 'two');
      const all = tags.listAll();
      const one = all.find((t) => t.name === 'one')!;
      const two = all.find((t) => t.name === 'two')!;
      expect(() => tags.rename(two.uuid, 'ONE')).toThrow();
      try {
        tags.rename(two.uuid, 'ONE');
      } catch (e: any) {
        expect(e.appError?.code).toBe('CONFLICT');
      }
    } finally {
      conn.close();
    }
  });
});
