export type EntityKind = 'field' | 'chapter' | 'detail';
export type EditorMode = 'rendered' | 'live' | 'raw';
export type ThemeMode = 'system' | 'light' | 'dark';
export type ImportPolicy = 'merge' | 'skip' | 'replace';

export type ExportScope =
  | { kind: 'full' }
  | { kind: 'fields'; fieldUuids: string[] }
  | { kind: 'chapters'; chapterUuids: string[] }
  | { kind: 'details'; detailUuids: string[] };

export interface DatabaseMetadata {
  uuid: string;
  name: string;
  description: string;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
  filePath: string;
}

export interface RecentDatabaseEntry {
  uuid?: string;
  filePath: string;
  displayName?: string;
  lastOpenedAt: string;
  exists?: boolean;
}

export interface LastSelection {
  fieldUuid: string | null;
  chapterUuid: string | null;
  detailUuid: string | null;
}

export interface SessionState {
  databasePath: string | null;
  home: boolean;
  editorMode: EditorMode | null;
  fieldFilter: string;
  chapterFilter: string;
  detailFilter: string;
  windowBounds: { x: number; y: number; width: number; height: number } | null;
  maximized: boolean;
  zoomLevel: number;
}

export type SessionPreferences = Pick<
  SessionState,
  'editorMode' | 'fieldFilter' | 'chapterFilter' | 'detailFilter'
>;

export interface Tag {
  uuid: string;
  name: string;
  normalizedName: string;
  createdAt: string;
  updatedAt: string;
  usageCount?: number;
}

export interface FieldEntity {
  uuid: string;
  name: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  tags: Tag[];
}

export interface ChapterEntity {
  uuid: string;
  fieldUuid: string;
  name: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  tags: Tag[];
}

export interface DetailEntity {
  uuid: string;
  chapterUuid: string;
  name: string;
  content: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  tags: Tag[];
}

export interface DeleteSummary {
  entityKind: EntityKind;
  uuid: string;
  name: string;
  childChapters: number;
  childDetails: number;
}

export interface SearchResult {
  databaseUuid: string;
  databaseName: string;
  fieldUuid: string;
  fieldName: string;
  chapterUuid: string;
  chapterName: string;
  detailUuid: string;
  detailName: string;
  snippet: string;
  matchSources: Array<'name' | 'content' | 'tag'>;
}

export interface BackupEntry {
  fileName: string;
  filePath: string;
  createdAt: string;
  sizeBytes: number;
  databaseUuid?: string;
  databaseName?: string;
}

export interface AppSettings {
  theme: ThemeMode;
  editorFontSize: number;
  editorLineSpacing: number;
  defaultEditorMode: EditorMode;
  autoSaveEnabled: boolean;
  autoSaveDelayMs: number;
  autoBackupEnabled: boolean;
  backupRetentionCount: number;
  backupDirectory: string;
  defaultDatabaseDirectory: string;
  panelWidths: {
    fields: number;
    chapters: number;
  };
  confirmDeletes: boolean;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  editorFontSize: 14,
  editorLineSpacing: 1.6,
  defaultEditorMode: 'live',
  autoSaveEnabled: true,
  autoSaveDelayMs: 800,
  autoBackupEnabled: false,
  backupRetentionCount: 10,
  backupDirectory: '',
  defaultDatabaseDirectory: '',
  panelWidths: {
    fields: 240,
    chapters: 260,
  },
  confirmDeletes: true,
};

export interface ArchivePreviewItem {
  uuid: string;
  name: string;
  status: 'new' | 'existing' | 'update' | 'conflict';
  parentUuid?: string;
  reason?: string;
}

export interface ArchivePreview {
  formatVersion: number;
  encrypted: boolean;
  sourceDatabaseUuid?: string;
  sourceDatabaseName?: string;
  exportedAt: string;
  counts: {
    fields: number;
    chapters: number;
    details: number;
    tags: number;
  };
  items: {
    fields: ArchivePreviewItem[];
    chapters: ArchivePreviewItem[];
    details: ArchivePreviewItem[];
  };
  conflicts: string[];
  potentialDeletions: number;
}

export interface ArchiveImportResult {
  appliedFields: number;
  appliedChapters: number;
  appliedDetails: number;
  appliedTags: number;
  skippedCount: number;
  replacedCount: number;
  mergedCount: number;
}

export interface DatabaseStateSnapshot {
  metadata: DatabaseMetadata;
  lastSelection: LastSelection;
  fields: FieldEntity[];
  tags: Tag[];
}

export interface ArchiveExportRequest {
  outputPath: string;
  scope: ExportScope;
  password?: string;
}

export interface ArchivePreviewRequest {
  archivePath: string;
  policy: ImportPolicy;
  password?: string;
}

export interface ArchiveApplyRequest {
  archivePath: string;
  policy: ImportPolicy;
  password?: string;
}

export interface DatabaseCreateRequest {
  filePath: string;
  name: string;
  description?: string;
}

export interface DatabaseUpdateMetaRequest {
  name: string;
  description?: string;
}

export interface TagAttachRequest {
  entityKind: EntityKind;
  entityUuid: string;
  tagName: string;
}

export interface TagDetachRequest {
  entityKind: EntityKind;
  entityUuid: string;
  tagUuid: string;
}

export interface TagRenameRequest {
  tagUuid: string;
  newName: string;
}
