import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createKnowledgeBaseFile, openKnowledgeBaseFile } from '../../src/main/db/connection';
import { BackupService } from '../../src/main/services/backupService';
import { RecentDatabasesStore } from '../../src/main/services/recentDatabasesStore';
import { SettingsStore } from '../../src/main/services/settingsStore';
import { DEFAULT_APP_SETTINGS } from '../../src/shared/types';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'kbase-svc-'));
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

describe('SettingsStore', () => {
  it('returns defaults when missing and persists updates atomically', () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const store = new SettingsStore(dir);

    const initial = store.get();
    expect(initial.theme).toBe(DEFAULT_APP_SETTINGS.theme);
    expect(initial.editorFontSize).toBe(DEFAULT_APP_SETTINGS.editorFontSize);

    const updated = store.update({ theme: 'dark', editorFontSize: 18 });
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.data.theme).toBe('dark');
      expect(updated.data.editorFontSize).toBe(18);
    }

    const reloaded = new SettingsStore(dir).get();
    expect(reloaded.theme).toBe('dark');
    expect(reloaded.editorFontSize).toBe(18);
  });

  it('rejects invalid patch', () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const store = new SettingsStore(dir);
    const res = store.update({ editorFontSize: 9999 } as any);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('handles corrupt JSON gracefully', () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const store = new SettingsStore(dir);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(store.getFilePath(), '{not json', 'utf8');
    const settings = store.get();
    expect(settings.theme).toBe(DEFAULT_APP_SETTINGS.theme);
  });
});

describe('RecentDatabasesStore', () => {
  it('records, dedupes, lists with exists flag, and removes', () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const store = new RecentDatabasesStore(dir);
    const dbPath = path.join(dir, 'a.kbase.db');
    fs.writeFileSync(dbPath, '');

    const recorded = store.record({ filePath: dbPath, displayName: 'A', uuid: 'u1' });
    expect(recorded.length).toBe(1);
    expect(recorded[0]!.exists).toBe(true);
    expect(recorded[0]!.displayName).toBe('A');

    // dedupe by path
    const recorded2 = store.record({ filePath: dbPath, displayName: 'A2', uuid: 'u1' });
    expect(recorded2.length).toBe(1);
    expect(recorded2[0]!.displayName).toBe('A2');

    const missingPath = path.join(dir, 'missing.kbase.db');
    store.record({ filePath: missingPath, displayName: 'Missing', uuid: 'u2' });
    const list = store.list();
    expect(list.length).toBe(2);
    const missing = list.find((e) => e.filePath === missingPath);
    expect(missing?.exists).toBe(false);

    const afterRemove = store.remove(missingPath);
    expect(afterRemove.find((e) => e.filePath === missingPath)).toBeUndefined();
    // file was never deleted by store (it didn't exist anyway) - but ensure remove only touched json
    expect(fs.existsSync(dbPath)).toBe(true);
  });

  it('handles corrupt JSON gracefully', () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const store = new RecentDatabasesStore(dir);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(store.getFilePath(), 'not-json', 'utf8');
    expect(store.list()).toEqual([]);
  });
});

describe('BackupService', () => {
  it('creates, lists, and deletes backups', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const dbPath = path.join(dir, 'main.kbase.db');
    const backupDir = path.join(dir, 'backups');
    const conn = createKnowledgeBaseFile(dbPath, 'Backup Me', '');
    try {
      const service = new BackupService();
      const created = await service.createBackup(conn, backupDir, conn.getMetadata(), 10);
      expect(created.ok).toBe(true);
      if (!created.ok) return;
      expect(fs.existsSync(created.data.filePath)).toBe(true);
      expect(created.data.databaseName).toBe('Backup Me');

      const list = service.listBackups(backupDir);
      expect(list.ok).toBe(true);
      if (list.ok) {
        expect(list.data.length).toBe(1);
        expect(list.data[0]!.fileName).toContain('.kbase.db');
      }

      const deleted = service.deleteBackup(created.data.filePath, backupDir);
      expect(deleted.ok).toBe(true);
      expect(fs.existsSync(created.data.filePath)).toBe(false);
    } finally {
      conn.close();
    }
  });

  it('restores a backup to a target path', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const dbPath = path.join(dir, 'main.kbase.db');
    const backupDir = path.join(dir, 'backups');
    const restorePath = path.join(dir, 'restored.kbase.db');
    const conn = createKnowledgeBaseFile(dbPath, 'Original', '');
    try {
      // add some data
      conn.db
        .prepare(
          `INSERT INTO fields(uuid,name,sort_order,created_at,updated_at) VALUES ('f1','Field 1',0,datetime('now'),datetime('now'))`,
        )
        .run();

      const service = new BackupService();
      const created = await service.createBackup(conn, backupDir, conn.getMetadata(), 10);
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const restored = await service.restoreBackup(created.data.filePath, restorePath);
      expect(restored.ok).toBe(true);
      if (restored.ok) {
        expect(restored.data.name).toBe('Original');
      }

      const restoredConn = openKnowledgeBaseFile(restorePath);
      try {
        const row = restoredConn.db.prepare(`SELECT name FROM fields WHERE uuid='f1'`).get() as
          { name: string } | undefined;
        expect(row?.name).toBe('Field 1');
      } finally {
        restoredConn.close();
      }
    } finally {
      conn.close();
    }
  });

  it('prevents path traversal on delete', async () => {
    const dir = makeTempDir();
    tempDirs.push(dir);
    const backupDir = path.join(dir, 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const outside = path.join(dir, 'outside.kbase.db');
    fs.writeFileSync(outside, 'x');

    const service = new BackupService();
    const res = service.deleteBackup(outside, backupDir);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('VALIDATION_ERROR');
    }
    expect(fs.existsSync(outside)).toBe(true);
  });
});
