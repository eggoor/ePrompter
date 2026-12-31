import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { createKnowledgeBaseFile, openKnowledgeBaseFile } from '../../src/main/db/connection';
import { CURRENT_SCHEMA_VERSION, runMigrations } from '../../src/main/db/schema';
import { DatabaseManager } from '../../src/main/db/databaseManager';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'kbase-db-'));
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

describe('database connection and migrations', () => {
  it('creates a new knowledge base file with metadata and schema', () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const filePath = path.join(dir, 'test.kbase.db');

    const conn = createKnowledgeBaseFile(filePath, 'My KB', 'Desc');
    try {
      const meta = conn.getMetadata();
      expect(meta.name).toBe('My KB');
      expect(meta.description).toBe('Desc');
      expect(meta.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
      expect(meta.uuid).toMatch(/^[0-9a-f-]{36}$/i);
      expect(fs.existsSync(filePath)).toBe(true);

      // tables exist
      const tables = conn.db
        .prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`)
        .all() as Array<{ name: string }>;
      const names = tables.map((t) => t.name);
      expect(names).toContain('database_meta');
      expect(names).toContain('fields');
      expect(names).toContain('chapters');
      expect(names).toContain('details');
      expect(names).toContain('tags');
      expect(names).toContain('field_tags');
      expect(names).toContain('chapter_tags');
      expect(names).toContain('detail_tags');
      expect(names).toContain('details_fts');
      expect(names).toContain('app_state');
      expect(names).toContain('schema_migrations');
    } finally {
      conn.close();
    }
  });

  it('opens an existing knowledge base and reads metadata', () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const filePath = path.join(dir, 'open.kbase.db');
    const created = createKnowledgeBaseFile(filePath, 'Open Me', '');
    const createdMeta = created.getMetadata();
    created.close();

    const opened = openKnowledgeBaseFile(filePath);
    try {
      const meta = opened.getMetadata();
      expect(meta.uuid).toBe(createdMeta.uuid);
      expect(meta.name).toBe('Open Me');
      expect(meta.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    } finally {
      opened.close();
    }
  });

  it('rejects a non-kbase sqlite file as DB_INVALID', () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const filePath = path.join(dir, 'other.db');
    const db = new Database(filePath);
    db.exec('CREATE TABLE nope(id INTEGER);');
    db.close();

    expect(() => openKnowledgeBaseFile(filePath)).toThrow();
    try {
      openKnowledgeBaseFile(filePath);
    } catch (e: any) {
      expect(e.appError?.code ?? e.code).toBe('DB_INVALID');
    }
  });

  it('rejects a missing file as NOT_FOUND', () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const filePath = path.join(dir, 'missing.kbase.db');
    try {
      openKnowledgeBaseFile(filePath);
      throw new Error('should have thrown');
    } catch (e: any) {
      expect(e.appError?.code).toBe('NOT_FOUND');
    }
  });

  it('rejects a newer schema as DB_INCOMPATIBLE', () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const filePath = path.join(dir, 'future.kbase.db');
    const conn = createKnowledgeBaseFile(filePath, 'Future', '');
    conn.db
      .prepare(`UPDATE database_meta SET schema_version = ? WHERE id = 1`)
      .run(CURRENT_SCHEMA_VERSION + 1);
    conn.close();

    try {
      openKnowledgeBaseFile(filePath);
      throw new Error('should have thrown');
    } catch (e: any) {
      expect(e.appError?.code).toBe('DB_INCOMPATIBLE');
    }
  });

  it('runMigrations is idempotent', () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const filePath = path.join(dir, 'idem.kbase.db');
    const conn = createKnowledgeBaseFile(filePath, 'Idem', '');
    try {
      expect(() => runMigrations(conn.db)).not.toThrow();
      expect(() => runMigrations(conn.db)).not.toThrow();
      const meta = conn.getMetadata();
      expect(meta.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    } finally {
      conn.close();
    }
  });
});

describe('DatabaseManager', () => {
  it('creates, snapshots, updates meta, and closes', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const filePath = path.join(dir, 'mgr.kbase.db');
    const mgr = new DatabaseManager();

    const created = await mgr.create(filePath, 'Mgr DB', 'desc');
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.data.metadata.name).toBe('Mgr DB');
    expect(created.data.fields).toEqual([]);
    expect(created.data.tags).toEqual([]);
    expect(created.data.lastSelection).toEqual({
      fieldUuid: null,
      chapterUuid: null,
      detailUuid: null,
    });

    const metaRes = mgr.updateMeta('Renamed', 'new desc');
    expect(metaRes.ok).toBe(true);
    if (metaRes.ok) {
      expect(metaRes.data.name).toBe('Renamed');
      expect(metaRes.data.description).toBe('new desc');
    }

    const snap = mgr.getSnapshot();
    expect(snap.ok).toBe(true);
    if (snap.ok) {
      expect(snap.data.metadata.name).toBe('Renamed');
    }

    const closed = mgr.close();
    expect(closed.ok).toBe(true);
    const afterClose = mgr.getSnapshot();
    expect(afterClose.ok).toBe(false);
    if (!afterClose.ok) {
      expect(afterClose.error.code).toBe('DB_NOT_OPEN');
    }
  });

  it('open keeps previous active DB when opening a bad target fails', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const goodPath = path.join(dir, 'good.kbase.db');
    const badPath = path.join(dir, 'bad.kbase.db');
    fs.writeFileSync(badPath, 'not a sqlite db');

    const mgr = new DatabaseManager();
    const created = await mgr.create(goodPath, 'Good', '');
    expect(created.ok).toBe(true);

    const openBad = await mgr.open(badPath);
    expect(openBad.ok).toBe(false);

    // Previous DB should still be active and usable.
    const snap = mgr.getSnapshot();
    expect(snap.ok).toBe(true);
    if (snap.ok) {
      expect(snap.data.metadata.name).toBe('Good');
    }

    mgr.close();
  });

  it('saves and validates last selection', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const filePath = path.join(dir, 'sel.kbase.db');
    const mgr = new DatabaseManager();
    const created = await mgr.create(filePath, 'Sel', '');
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const field = mgr.fields().create('Field A');
    const chapter = mgr.chapters().create(field.uuid, 'Chapter A');
    const detail = mgr.details().listByChapter(chapter.uuid)[0]!;
    mgr.details().updateContent(detail.uuid, 'hi');

    const saveRes = mgr.saveLastSelection({
      fieldUuid: field.uuid,
      chapterUuid: chapter.uuid,
      detailUuid: detail.uuid,
    });
    expect(saveRes.ok).toBe(true);

    const snap = mgr.getSnapshot();
    expect(snap.ok).toBe(true);
    if (snap.ok) {
      expect(snap.data.lastSelection).toEqual({
        fieldUuid: field.uuid,
        chapterUuid: chapter.uuid,
        detailUuid: detail.uuid,
      });
    }

    // Delete field; selection should be sanitized.
    mgr.fields().delete(field.uuid);
    const snap2 = mgr.getSnapshot();
    expect(snap2.ok).toBe(true);
    if (snap2.ok) {
      expect(snap2.data.lastSelection).toEqual({
        fieldUuid: null,
        chapterUuid: null,
        detailUuid: null,
      });
    }

    mgr.close();
  });
});
