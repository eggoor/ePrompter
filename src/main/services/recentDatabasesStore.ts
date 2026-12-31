import fs from 'node:fs';
import path from 'node:path';
import type { RecentDatabaseEntry } from '../../shared/types';

interface StoredRecentDatabaseEntry {
  uuid?: string;
  filePath: string;
  displayName?: string;
  lastOpenedAt: string;
}

const MAX_RECENTS = 25;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePathForCompare(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function sanitizeEntry(value: unknown): StoredRecentDatabaseEntry | null {
  if (!isRecord(value)) return null;
  const filePath = typeof value.filePath === 'string' ? value.filePath : null;
  const lastOpenedAt = typeof value.lastOpenedAt === 'string' ? value.lastOpenedAt : null;
  if (
    !filePath ||
    filePath.trim().length === 0 ||
    !lastOpenedAt ||
    lastOpenedAt.trim().length === 0
  ) {
    return null;
  }
  const entry: StoredRecentDatabaseEntry = {
    filePath,
    lastOpenedAt,
  };
  if (typeof value.uuid === 'string' && value.uuid.trim().length > 0) {
    entry.uuid = value.uuid;
  }
  if (typeof value.displayName === 'string' && value.displayName.trim().length > 0) {
    entry.displayName = value.displayName;
  }
  return entry;
}

function toPublic(entry: StoredRecentDatabaseEntry): RecentDatabaseEntry {
  return {
    ...entry,
    exists: fs.existsSync(entry.filePath),
  };
}

export class RecentDatabasesStore {
  private readonly filePath: string;

  constructor(configDir: string) {
    this.filePath = path.join(configDir, 'recent-databases.json');
  }

  getFilePath(): string {
    return this.filePath;
  }

  private ensureDir(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
  }

  private readAll(): StoredRecentDatabaseEntry[] {
    try {
      if (!fs.existsSync(this.filePath)) {
        return [];
      }
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as unknown;
      if (!Array.isArray(raw)) {
        return [];
      }
      const entries: StoredRecentDatabaseEntry[] = [];
      for (const item of raw) {
        const sanitized = sanitizeEntry(item);
        if (sanitized) entries.push(sanitized);
      }
      return entries;
    } catch {
      return [];
    }
  }

  private writeAll(entries: StoredRecentDatabaseEntry[]): void {
    this.ensureDir();
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(entries, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  list(): RecentDatabaseEntry[] {
    return this.readAll()
      .sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt))
      .map(toPublic);
  }

  record(entry: {
    uuid?: string;
    filePath: string;
    displayName?: string;
    lastOpenedAt?: string;
  }): RecentDatabaseEntry[] {
    const nowIso = entry.lastOpenedAt ?? new Date().toISOString();
    const next: StoredRecentDatabaseEntry = {
      filePath: entry.filePath,
      lastOpenedAt: nowIso,
    };
    if (entry.uuid && entry.uuid.trim().length > 0) next.uuid = entry.uuid;
    if (entry.displayName && entry.displayName.trim().length > 0)
      next.displayName = entry.displayName;

    const key = normalizePathForCompare(entry.filePath);
    const existing = this.readAll();
    const deduped: StoredRecentDatabaseEntry[] = [];
    for (const item of existing) {
      const samePath = normalizePathForCompare(item.filePath) === key;
      const sameUuid = Boolean(next.uuid && item.uuid && item.uuid === next.uuid);
      if (samePath || sameUuid) {
        continue;
      }
      deduped.push(item);
    }

    const merged = [next, ...deduped]
      .sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt))
      .slice(0, MAX_RECENTS);

    this.writeAll(merged);
    return merged.map(toPublic);
  }

  remove(filePath: string): RecentDatabaseEntry[] {
    const key = normalizePathForCompare(filePath);
    const existing = this.readAll();
    const filtered = existing.filter((item) => normalizePathForCompare(item.filePath) !== key);
    this.writeAll(filtered);
    return filtered.sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt)).map(toPublic);
  }
}
