import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DatabaseManager } from '../../src/main/db/databaseManager';
import { ArchiveService } from '../../src/main/services/archiveService';

const directories: string[] = [];
const managers: DatabaseManager[] = [];

function temporaryDirectory(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kbase-archive-'));
  directories.push(directory);
  return directory;
}

async function createManager(directory: string, name: string): Promise<DatabaseManager> {
  const manager = new DatabaseManager();
  managers.push(manager);
  const created = await manager.create(path.join(directory, `${name}.kbase.db`), name);
  expect(created.ok).toBe(true);
  return manager;
}

afterEach(() => {
  for (const manager of managers.splice(0)) manager.close();
  for (const directory of directories.splice(0))
    fs.rmSync(directory, { recursive: true, force: true });
});

describe('portable archives', () => {
  it('round-trips a selected chapter with its elaboration, tags and exact Markdown', async () => {
    const directory = temporaryDirectory();
    const source = await createManager(directory, 'source');
    const field = source.fields().create('Field');
    const chapter = source.chapters().create(field.uuid, 'Chapter');
    const detail = source.details().listByChapter(chapter.uuid)[0]!;
    source.details().updateContent(detail.uuid, '# Heading\n\n- [ ] task\n');
    source.chapters().create(field.uuid, 'Excluded');
    source.tags().attach('chapter', chapter.uuid, 'Example');
    const archivePath = path.join(directory, 'selected.kbase');
    const exported = await new ArchiveService(source).exportArchive({
      outputPath: archivePath,
      scope: { kind: 'chapters', chapterUuids: [chapter.uuid] },
    });
    expect(exported.ok).toBe(true);

    const target = await createManager(directory, 'target');
    const service = new ArchiveService(target);
    const preview = await service.previewArchiveImport({ archivePath, policy: 'merge' });
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.data.counts).toEqual({ fields: 1, chapters: 1, details: 1, tags: 1 });
    expect(preview.data.items.details[0]?.status).toBe('new');

    const imported = await service.applyArchiveImport({ archivePath, policy: 'merge' });
    expect(imported.ok).toBe(true);
    const restored = target.details().getByUuid(detail.uuid);
    expect(restored?.content).toBe('# Heading\n\n- [ ] task\n');
    expect(
      target
        .chapters()
        .getByUuid(chapter.uuid)
        ?.tags.map((tag) => tag.name),
    ).toEqual(['Example']);
    expect(target.details().listByChapter(chapter.uuid)).toHaveLength(1);
    expect(target.fields().getByUuid(field.uuid)?.name).toBe('Field');
    expect(
      target
        .search()
        .searchGlobal('Heading')
        .some((hit) => hit.detailUuid === detail.uuid),
    ).toBe(true);

    const skipped = await service.applyArchiveImport({ archivePath, policy: 'skip' });
    expect(skipped.ok && skipped.data.skippedCount).toBe(3);
    target.details().updateContent(detail.uuid, 'local edits');
    const replaced = await service.applyArchiveImport({ archivePath, policy: 'replace' });
    expect(replaced.ok && replaced.data.replacedCount).toBe(3);
    expect(target.details().getByUuid(detail.uuid)?.content).toBe('# Heading\n\n- [ ] task\n');

    const otherField = target.fields().create('Other field');
    target
      .getActiveConnection()
      .db.prepare('UPDATE chapters SET field_uuid = ? WHERE uuid = ?')
      .run(otherField.uuid, chapter.uuid);
    const conflict = await service.previewArchiveImport({ archivePath, policy: 'replace' });
    expect(conflict.ok && conflict.data.items.chapters[0]?.status).toBe('conflict');
    expect(conflict.ok && conflict.data.conflicts).toHaveLength(1);
  });

  it('leaves the database unchanged when an archive cannot be read', async () => {
    const directory = temporaryDirectory();
    const manager = await createManager(directory, 'target');
    manager.fields().create('Existing');
    const archivePath = path.join(directory, 'invalid.kbase');
    fs.writeFileSync(archivePath, 'not an archive');
    const result = await new ArchiveService(manager).applyArchiveImport({
      archivePath,
      policy: 'replace',
    });
    expect(result.ok).toBe(false);
    expect(
      manager
        .fields()
        .list()
        .map((field) => field.name),
    ).toEqual(['Existing']);
  });
});
