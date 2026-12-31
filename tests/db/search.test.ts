import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createKnowledgeBaseFile } from '../../src/main/db/connection';
import {
  ChapterRepository,
  DetailRepository,
  FieldRepository,
  SearchRepository,
  TagRepository,
} from '../../src/main/db/repositories';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'kbase-search-'));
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
  const filePath = path.join(dir, 'search.kbase.db');
  const conn = createKnowledgeBaseFile(filePath, 'Search DB', '');
  const fields = new FieldRepository(conn.db);
  const chapters = new ChapterRepository(conn.db);
  const details = new DetailRepository(conn.db);
  const tags = new TagRepository(conn.db);
  const search = new SearchRepository(conn.db, {
    getDatabaseMeta: () => {
      const meta = conn.getMetadata();
      return { uuid: meta.uuid, name: meta.name };
    },
  });
  return { conn, fields, chapters, details, tags, search };
}

describe('SearchRepository', () => {
  it('finds matches in detail name and content', () => {
    const { conn, fields, chapters, details, search } = setup();
    try {
      const f = fields.create('Programming');
      const c = chapters.create(f.uuid, 'Generics');
      const other = chapters.create(f.uuid, 'Other');
      details.updateContent(details.listByChapter(c.uuid)[0]!.uuid, 'Generic types are powerful.');
      details.updateContent(details.listByChapter(other.uuid)[0]!.uuid, 'Nothing here.');

      const byName = search.searchGlobal('Generics');
      expect(byName.length).toBe(1);
      expect(byName[0]!.detailName).toBe('Generics');
      expect(byName[0]!.matchSources).toContain('name');

      const byContent = search.searchGlobal('powerful');
      expect(byContent.length).toBe(1);
      expect(byContent[0]!.matchSources).toContain('content');
      expect(byContent[0]!.databaseName).toBe('Search DB');
      expect(byContent[0]!.fieldName).toBe('Programming');
      expect(byContent[0]!.chapterName).toBe('Generics');
    } finally {
      conn.close();
    }
  });

  it('finds matches by tag and updates when tags change', () => {
    const { conn, fields, chapters, details, tags, search } = setup();
    try {
      const f = fields.create('Field');
      const c = chapters.create(f.uuid, 'Chapter');
      const d = details.listByChapter(c.uuid)[0]!;
      details.updateContent(d.uuid, 'content');

      expect(search.searchGlobal('important')).toEqual([]);

      tags.attach('chapter', c.uuid, 'important');
      const results = search.searchGlobal('important');
      expect(results.length).toBe(1);
      expect(results[0]!.matchSources).toContain('tag');

      // detach should remove tag match
      const tagList = tags.getTagsForEntity('chapter', c.uuid);
      tags.detach('chapter', c.uuid, tagList[0]!.uuid);
      expect(search.searchGlobal('important')).toEqual([]);
    } finally {
      conn.close();
    }
  });

  it('handles punctuation and quotes safely', () => {
    const { conn, fields, chapters, details, search } = setup();
    try {
      const f = fields.create('Langs');
      const c = chapters.create(f.uuid, 'C++');
      details.updateContent(
        details.listByChapter(c.uuid)[0]!.uuid,
        'Use std::vector and foo:bar patterns. Also say "hello".',
      );
      const regex = chapters.create(f.uuid, 'Regex');
      details.updateContent(
        details.listByChapter(regex.uuid)[0]!.uuid,
        'Symbols like (a+b)*? should not crash.',
      );

      expect(() => search.searchGlobal('C++')).not.toThrow();
      expect(search.searchGlobal('C++').length).toBeGreaterThan(0);

      expect(() => search.searchGlobal('foo:bar')).not.toThrow();
      expect(search.searchGlobal('foo:bar').length).toBeGreaterThan(0);

      expect(() => search.searchGlobal('"hello"')).not.toThrow();
      expect(search.searchGlobal('"hello"').length).toBeGreaterThan(0);

      expect(() => search.searchGlobal('(a+b)*?')).not.toThrow();
    } finally {
      conn.close();
    }
  });

  it('returns empty for blank query', () => {
    const { conn, search } = setup();
    try {
      expect(search.searchGlobal('')).toEqual([]);
      expect(search.searchGlobal('   ')).toEqual([]);
    } finally {
      conn.close();
    }
  });

  it('updates FTS when detail content is updated', () => {
    const { conn, fields, chapters, details, search } = setup();
    try {
      const f = fields.create('Field');
      const c = chapters.create(f.uuid, 'Chapter');
      const d = details.listByChapter(c.uuid)[0]!;
      details.updateContent(d.uuid, 'initial apples');

      expect(search.searchGlobal('apples').length).toBe(1);
      expect(search.searchGlobal('oranges').length).toBe(0);

      details.updateContent(d.uuid, 'now oranges');
      expect(search.searchGlobal('apples').length).toBe(0);
      expect(search.searchGlobal('oranges').length).toBe(1);
    } finally {
      conn.close();
    }
  });
});
