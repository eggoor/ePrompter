import type { Result } from './errors';
import type {
  DatabaseStateSnapshot,
  DatabaseMetadata,
  RecentDatabaseEntry,
  LastSelection,
  FieldEntity,
  ChapterEntity,
  DetailEntity,
  DeleteSummary,
  Tag,
  SearchResult,
  BackupEntry,
  AppSettings,
  ArchivePreview,
  ArchiveImportResult,
  DatabaseCreateRequest,
  DatabaseUpdateMetaRequest,
  TagAttachRequest,
  TagDetachRequest,
  TagRenameRequest,
  ArchiveExportRequest,
  ArchivePreviewRequest,
  ArchiveApplyRequest,
  ExportScope,
  EntityKind,
  EditorMode,
  ThemeMode,
  ImportPolicy,
  SessionState,
  SessionPreferences,
} from './types';

export const IPC_CHANNELS = {
  zoomStep: 'window:zoomStep',
  sessionGet: 'session:get',
  sessionUpdate: 'session:update',
  sessionHome: 'session:home',
  draftUpdate: 'draft:update',
  dbCreate: 'db:create',
  dbOpen: 'db:open',
  dbOpenPath: 'db:openPath',
  dbClose: 'db:close',
  dbGetActive: 'db:getActive',
  dbGetSnapshot: 'db:getSnapshot',
  dbUpdateMeta: 'db:updateMeta',
  dbGetRecents: 'db:getRecents',
  dbRemoveRecent: 'db:removeRecent',
  dbRevealInFolder: 'db:revealInFolder',
  dbSaveLastSelection: 'db:saveLastSelection',
  dbPickOpenPath: 'db:pickOpenPath',
  dbPickSavePath: 'db:pickSavePath',
  dbPickDirectory: 'db:pickDirectory',

  fieldList: 'field:list',
  fieldCreate: 'field:create',
  fieldRename: 'field:rename',
  fieldDelete: 'field:delete',
  fieldReorder: 'field:reorder',
  fieldGetDeleteSummary: 'field:getDeleteSummary',

  chapterList: 'chapter:list',
  chapterCreate: 'chapter:create',
  chapterRename: 'chapter:rename',
  chapterDelete: 'chapter:delete',
  chapterReorder: 'chapter:reorder',
  chapterGetDeleteSummary: 'chapter:getDeleteSummary',

  detailList: 'detail:list',
  detailGet: 'detail:get',
  detailUpdateContent: 'detail:updateContent',

  tagList: 'tag:list',
  tagAttach: 'tag:attach',
  tagDetach: 'tag:detach',
  tagRename: 'tag:rename',
  tagDelete: 'tag:delete',

  searchGlobal: 'search:global',

  archivePickExportPath: 'archive:pickExportPath',
  archiveExport: 'archive:export',
  archivePickImportPath: 'archive:pickImportPath',
  archivePreviewImport: 'archive:previewImport',
  archiveApplyImport: 'archive:applyImport',

  backupCreate: 'backup:create',
  backupList: 'backup:list',
  backupRestore: 'backup:restore',
  backupDelete: 'backup:delete',

  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',

  shellOpenExternal: 'shell:openExternal',
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

export interface KbaseApi {
  zoomStep(step: number): Promise<Result<null>>;
  sessionGet(): Promise<Result<SessionState>>;
  sessionUpdate(patch: Partial<SessionPreferences>): Promise<Result<SessionState>>;
  sessionHome(): Promise<Result<null>>;
  draftUpdate(draft: { uuid: string; content: string } | null): Promise<Result<null>>;
  dbCreate(req: DatabaseCreateRequest): Promise<Result<DatabaseStateSnapshot>>;
  dbOpen(): Promise<Result<DatabaseStateSnapshot | null>>;
  dbOpenPath(filePath: string): Promise<Result<DatabaseStateSnapshot>>;
  dbClose(): Promise<Result<null>>;
  dbGetActive(): Promise<Result<DatabaseStateSnapshot | null>>;
  dbGetSnapshot(): Promise<Result<DatabaseStateSnapshot>>;
  dbUpdateMeta(req: DatabaseUpdateMetaRequest): Promise<Result<DatabaseMetadata>>;
  dbGetRecents(): Promise<Result<RecentDatabaseEntry[]>>;
  dbRemoveRecent(filePath: string): Promise<Result<RecentDatabaseEntry[]>>;
  dbRevealInFolder(filePath: string): Promise<Result<null>>;
  dbSaveLastSelection(selection: LastSelection): Promise<Result<null>>;
  dbPickOpenPath(): Promise<Result<string | null>>;
  dbPickSavePath(suggestedName?: string): Promise<Result<string | null>>;
  dbPickDirectory(): Promise<Result<string | null>>;

  fieldList(): Promise<Result<FieldEntity[]>>;
  fieldCreate(name: string): Promise<Result<FieldEntity>>;
  fieldRename(uuid: string, name: string): Promise<Result<FieldEntity>>;
  fieldDelete(uuid: string): Promise<Result<DeleteSummary>>;
  fieldReorder(orderedUuids: string[]): Promise<Result<FieldEntity[]>>;
  fieldGetDeleteSummary(uuid: string): Promise<Result<DeleteSummary>>;

  chapterList(fieldUuid: string): Promise<Result<ChapterEntity[]>>;
  chapterCreate(fieldUuid: string, name: string): Promise<Result<ChapterEntity>>;
  chapterRename(uuid: string, name: string): Promise<Result<ChapterEntity>>;
  chapterDelete(uuid: string): Promise<Result<DeleteSummary>>;
  chapterReorder(fieldUuid: string, orderedUuids: string[]): Promise<Result<ChapterEntity[]>>;
  chapterGetDeleteSummary(uuid: string): Promise<Result<DeleteSummary>>;

  detailList(chapterUuid: string): Promise<Result<DetailEntity[]>>;
  detailGet(uuid: string): Promise<Result<DetailEntity>>;
  detailUpdateContent(uuid: string, content: string): Promise<Result<DetailEntity>>;

  tagList(): Promise<Result<Tag[]>>;
  tagAttach(req: TagAttachRequest): Promise<Result<Tag[]>>;
  tagDetach(req: TagDetachRequest): Promise<Result<Tag[]>>;
  tagRename(req: TagRenameRequest): Promise<Result<Tag>>;
  tagDelete(tagUuid: string): Promise<Result<null>>;

  searchGlobal(query: string): Promise<Result<SearchResult[]>>;

  archivePickExportPath(suggestedName?: string): Promise<Result<string | null>>;
  archiveExport(req: ArchiveExportRequest): Promise<Result<{ filePath: string }>>;
  archivePickImportPath(): Promise<Result<string | null>>;
  archivePreviewImport(req: ArchivePreviewRequest): Promise<Result<ArchivePreview>>;
  archiveApplyImport(req: ArchiveApplyRequest): Promise<Result<ArchiveImportResult>>;

  backupCreate(): Promise<Result<BackupEntry>>;
  backupList(): Promise<Result<BackupEntry[]>>;
  backupRestore(filePath: string): Promise<Result<DatabaseStateSnapshot>>;
  backupDelete(filePath: string): Promise<Result<null>>;

  settingsGet(): Promise<Result<AppSettings>>;
  settingsUpdate(patch: Partial<AppSettings>): Promise<Result<AppSettings>>;

  shellOpenExternal(url: string): Promise<Result<null>>;
}
