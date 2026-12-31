import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { err, ok, type Result } from '../../shared/errors';
import type { BackupEntry, DatabaseMetadata } from '../../shared/types';
import {
  openKnowledgeBaseFile,
  type KnowledgeBaseConnection,
  isDbError,
  toAppError,
} from '../db/connection';

function sanitizeName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned.length > 0 ? cleaned.slice(0, 60) : 'database';
}

function timestampForFilename(date = new Date()): string {
  // Filesystem-safe ISO-like UTC timestamp.
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function isInsideDir(dir: string, target: string): boolean {
  const resolvedDir = path.resolve(dir);
  const resolvedTarget = path.resolve(target);
  const relative = path.relative(resolvedDir, resolvedTarget);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function safeUnlink(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore
  }
}

function cleanupWalShm(filePath: string): void {
  safeUnlink(`${filePath}-wal`);
  safeUnlink(`${filePath}-shm`);
}

function readBackupMeta(filePath: string): { uuid?: string; name?: string } {
  let db: Database.Database | undefined;
  try {
    db = new Database(filePath, { readonly: true, fileMustExist: true });
    const row = db.prepare(`SELECT uuid, name FROM database_meta WHERE id = 1`).get() as
      { uuid?: string; name?: string } | undefined;
    return { uuid: row?.uuid, name: row?.name };
  } catch {
    return {};
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
}

export class BackupService {
  async createBackup(
    connection: KnowledgeBaseConnection,
    backupDir: string,
    meta: DatabaseMetadata,
    retentionCount = 10,
  ): Promise<Result<BackupEntry>> {
    const dir = path.resolve(backupDir);
    const safeName = sanitizeName(meta.name || 'database');
    const uuid8 = (meta.uuid || 'unknown').replace(/-/g, '').slice(0, 8) || 'unknown';
    const createdAt = new Date().toISOString();
    const fileName = `${safeName}-${uuid8}-${timestampForFilename(new Date(createdAt))}.kbase.db`;
    const destPath = path.join(dir, fileName);
    const tempPath = path.join(dir, `${fileName}.tmp`);

    try {
      fs.mkdirSync(dir, { recursive: true });

      // Clean any stale temp file.
      safeUnlink(tempPath);

      // Use better-sqlite3 online backup API.
      await connection.db.backup(tempPath);

      // Verify backup exists and is non-empty.
      const stat = fs.statSync(tempPath);
      if (!stat.isFile() || stat.size <= 0) {
        safeUnlink(tempPath);
        return err('BACKUP_FAILED', 'Backup file was not created correctly.', { destPath });
      }

      // Move into place.
      fs.renameSync(tempPath, destPath);

      // Prune old backups for this DB.
      const keep = Math.max(1, Math.floor(retentionCount));
      this.pruneBackups(dir, meta.uuid, keep);

      const finalStat = fs.statSync(destPath);
      const entry: BackupEntry = {
        fileName,
        filePath: destPath,
        createdAt,
        sizeBytes: finalStat.size,
        databaseUuid: meta.uuid,
        databaseName: meta.name,
      };
      return ok(entry);
    } catch (error) {
      safeUnlink(tempPath);
      // Don't delete destPath if it was already renamed; but if rename failed we cleaned temp.
      const appErr = isDbError(error) ? toAppError(error) : undefined;
      if (appErr) {
        return err('BACKUP_FAILED', appErr.message, { ...appErr.details, cause: appErr.code });
      }
      const message = error instanceof Error ? error.message : String(error);
      return err('BACKUP_FAILED', `Could not create backup: ${message}`, {
        cause: message,
        destPath,
      });
    }
  }

  listBackups(backupDir: string): Result<BackupEntry[]> {
    try {
      const dir = path.resolve(backupDir);
      if (!fs.existsSync(dir)) {
        return ok([]);
      }
      const names = fs.readdirSync(dir);
      const entries: BackupEntry[] = [];
      for (const name of names) {
        if (!name.toLowerCase().endsWith('.kbase.db')) continue;
        const fullPath = path.join(dir, name);
        try {
          const stat = fs.statSync(fullPath);
          if (!stat.isFile()) continue;
          const meta = readBackupMeta(fullPath);
          const entry: BackupEntry = {
            fileName: name,
            filePath: fullPath,
            createdAt: stat.mtime.toISOString(),
            sizeBytes: stat.size,
          };
          if (meta.uuid) entry.databaseUuid = meta.uuid;
          if (meta.name) entry.databaseName = meta.name;
          entries.push(entry);
        } catch {
          // ignore unreadable files
        }
      }
      entries.sort(
        (a, b) => b.createdAt.localeCompare(a.createdAt) || b.fileName.localeCompare(a.fileName),
      );
      return ok(entries);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return err('IO_ERROR', `Could not list backups: ${message}`, { cause: message });
    }
  }

  async restoreBackup(backupPath: string, targetPath: string): Promise<Result<DatabaseMetadata>> {
    const sourcePath = path.resolve(backupPath);
    const destPath = path.resolve(targetPath);
    const tempDest = `${destPath}.restore-tmp`;
    const safetyCopy = `${destPath}.before-restore.bak`;

    let validatedMeta: DatabaseMetadata | null = null;
    try {
      if (!fs.existsSync(sourcePath)) {
        return err('NOT_FOUND', 'The selected backup file was not found.', {
          backupPath: sourcePath,
        });
      }

      // Validate backup by opening it (integrity + schema + migrations).
      try {
        const conn = openKnowledgeBaseFile(sourcePath);
        validatedMeta = conn.getMetadata();
        conn.close();
      } catch (error) {
        const appErr = toAppError(error);
        return err(appErr.code, appErr.message, { ...appErr.details, backupPath: sourcePath });
      }

      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      safeUnlink(tempDest);
      cleanupWalShm(tempDest);

      // Copy backup to temp target using SQLite backup API (safe/consistent).
      const srcDb = new Database(sourcePath, { readonly: true, fileMustExist: true });
      try {
        await srcDb.backup(tempDest);
      } finally {
        try {
          srcDb.close();
        } catch {
          // ignore
        }
      }

      // Safety copy of existing target (if any).
      if (fs.existsSync(destPath)) {
        safeUnlink(safetyCopy);
        fs.copyFileSync(destPath, safetyCopy);
      }

      // Replace target atomically. Remove stale WAL/SHM for target first.
      cleanupWalShm(destPath);
      // On Windows, rename over existing file can fail; unlink then rename.
      if (fs.existsSync(destPath)) {
        fs.unlinkSync(destPath);
      }
      fs.renameSync(tempDest, destPath);
      cleanupWalShm(destPath);

      // Return metadata from the restored target.
      const restoredConn = openKnowledgeBaseFile(destPath);
      const meta = restoredConn.getMetadata();
      restoredConn.close();
      return ok(meta);
    } catch (error) {
      safeUnlink(tempDest);
      cleanupWalShm(tempDest);
      const appErr = toAppError(error);
      return err(
        appErr.code === 'INTERNAL_ERROR' ? 'IO_ERROR' : appErr.code,
        `Could not restore backup: ${appErr.message}`,
        { ...appErr.details, backupPath: sourcePath, targetPath: destPath },
      );
    } finally {
      // Keep safety copy? It's useful; but maybe not required. Leave it if created.
      // (No-op)
      void validatedMeta;
    }
  }

  deleteBackup(backupPath: string, backupDir: string): Result<null> {
    try {
      const dir = path.resolve(backupDir);
      const target = path.resolve(backupPath);
      if (!isInsideDir(dir, target)) {
        return err('VALIDATION_ERROR', 'Backup path is outside the backup directory.', {
          backupPath: target,
          backupDir: dir,
        });
      }
      if (!target.toLowerCase().endsWith('.kbase.db')) {
        return err('VALIDATION_ERROR', 'Only .kbase.db backup files can be deleted.', {
          backupPath: target,
        });
      }
      if (!fs.existsSync(target)) {
        return err('NOT_FOUND', 'The selected backup file was not found.', { backupPath: target });
      }
      fs.unlinkSync(target);
      return ok(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return err('IO_ERROR', `Could not delete backup: ${message}`, { cause: message });
    }
  }

  private pruneBackups(backupDir: string, databaseUuid: string, retentionCount: number): void {
    try {
      const list = this.listBackups(backupDir);
      if (!list.ok) return;
      const matching = list.data.filter((entry) => entry.databaseUuid === databaseUuid);
      const toDelete = matching.slice(Math.max(0, retentionCount));
      for (const entry of toDelete) {
        // Only delete inside backupDir
        const dir = path.resolve(backupDir);
        const target = path.resolve(entry.filePath);
        if (!isInsideDir(dir, target)) continue;
        if (!target.toLowerCase().endsWith('.kbase.db')) continue;
        safeUnlink(target);
      }
    } catch {
      // ignore prune errors
    }
  }
}
