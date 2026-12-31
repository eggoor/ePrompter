import { app, BrowserWindow, dialog, ipcMain, shell, screen } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import type { IpcMainInvokeEvent } from 'electron';
import { DatabaseManager, type DatabaseManagerOptions } from './db/databaseManager';
import { SettingsStore } from './services/settingsStore';
import { RecentDatabasesStore } from './services/recentDatabasesStore';
import { SessionStore } from './services/sessionStore';
import { zoomShortcutStep } from '../shared/zoomShortcuts';
import { BackupService } from './services/backupService';
import { ArchiveService } from './services/archiveService';
import { err, ok, type Result } from '../shared/errors';
import { toAppError, isDbError } from './db/connection';
import { IPC_CHANNELS } from '../shared/ipc';
import type {
  AppSettings,
  ArchiveApplyRequest,
  ArchiveExportRequest,
  ArchivePreviewRequest,
  DatabaseCreateRequest,
  DatabaseUpdateMetaRequest,
  LastSelection,
  RecentDatabaseEntry,
  TagAttachRequest,
  TagDetachRequest,
  TagRenameRequest,
} from '../shared/types';

const DEV_SERVER_URL = process.env.ELECTRON_RENDERER_URL ?? 'http://localhost:5173';
const DEV_SERVER_PORT = 5173;

function getConfigDir(): string {
  return path.join(app.getPath('userData'), 'config');
}

function getDefaultBackupDir(): string {
  return path.join(app.getPath('userData'), 'backups');
}

function getDefaultDatabaseDir(): string {
  return path.join(app.getPath('userData'), 'databases');
}

function databaseFilePath(filePath: string): string {
  if (filePath.toLowerCase().endsWith('.kbase.db')) return filePath;
  return filePath.replace(/(?:\.kbase|\.db)$/i, '') + '.kbase.db';
}

class Application {
  private mainWindow: BrowserWindow | null = null;
  private pendingDraft: { uuid: string; content: string } | null = null;
  private dbManager: DatabaseManager;
  private settingsStore: SettingsStore;
  private recentsStore: RecentDatabasesStore;
  private sessionStore: SessionStore;
  private backupService: BackupService;
  private archiveService: ArchiveService;

  constructor() {
    const configDir = getConfigDir();
    this.settingsStore = new SettingsStore(configDir);
    this.recentsStore = new RecentDatabasesStore(configDir);
    this.sessionStore = new SessionStore(configDir);
    this.backupService = new BackupService();
    this.dbManager = new DatabaseManager({
      onDatabaseOpened: async (meta) => {
        this.pendingDraft = null;
        this.sessionStore.update({ databasePath: meta.filePath, home: false });
        try {
          this.recentsStore.record({
            uuid: meta.uuid,
            filePath: meta.filePath,
            displayName: meta.name,
          });
        } catch {
          // Recents are best-effort; never block open/create.
        }
        await this.runAutoBackup();
      },
    } satisfies DatabaseManagerOptions);
    this.archiveService = new ArchiveService(this.dbManager);
  }

  private async runAutoBackup(): Promise<void> {
    try {
      const settings = this.settingsStore.get();
      if (!settings.autoBackupEnabled || !this.dbManager.hasActive()) return;
      const conn = this.dbManager.getActiveConnection();
      const meta = conn.getMetadata();
      await this.backupService.createBackup(
        conn,
        settings.backupDirectory || getDefaultBackupDir(),
        meta,
        settings.backupRetentionCount,
      );
    } catch {
      // Auto backup is best-effort.
    }
  }

  private getWindow(): BrowserWindow | null {
    return this.mainWindow ?? BrowserWindow.getFocusedWindow() ?? null;
  }

  async restoreSession(): Promise<void> {
    const session = this.sessionStore.get();
    const lastPath = this.sessionStore.exists()
      ? !session.home
        ? session.databasePath
        : null
      : this.recentsStore.list().find((entry) => entry.exists)?.filePath;
    if (!lastPath || !fs.existsSync(lastPath)) return;
    const result = await this.dbManager.open(lastPath);
    if (!result.ok) this.sessionStore.update({ home: true });
  }

  async createWindow(): Promise<void> {
    const session = this.sessionStore.get();
    const bounds = session.windowBounds;
    const visibleBounds =
      bounds &&
      screen
        .getAllDisplays()
        .some(
          ({ workArea: area }) =>
            bounds.x < area.x + area.width &&
            bounds.x + bounds.width > area.x &&
            bounds.y < area.y + area.height &&
            bounds.y + bounds.height > area.y,
        )
        ? bounds
        : null;
    const window = new BrowserWindow({
      width: 1280,
      height: 860,
      ...(visibleBounds ?? {}),
      minWidth: 900,
      minHeight: 640,
      ...(process.platform === 'win32' ? { autoHideMenuBar: true } : {}),
      show: false,
      title: 'ePrompter',
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        webSecurity: true,
      },
    });

    if (process.platform === 'win32') window.setMenuBarVisibility(false);

    window.webContents.setZoomLevel(session.zoomLevel);
    window.webContents.on('before-input-event', (event, input) => {
      const step = zoomShortcutStep(input);
      if (!step) return;
      event.preventDefault();
      window.webContents.setZoomLevel(window.webContents.getZoomLevel() + step);
    });

    if (session.maximized) window.maximize();
    window.on('close', (event) => {
      if (this.pendingDraft && this.dbManager.hasActive()) {
        const shouldSave = this.settingsStore.get().autoSaveEnabled
          ? 0
          : dialog.showMessageBoxSync(window, {
              type: 'question',
              message: 'Save changes to the elaboration?',
              buttons: ['Save', 'Discard', 'Cancel'],
              defaultId: 0,
              cancelId: 2,
            });
        if (shouldSave === 2) {
          event.preventDefault();
          return;
        }
        if (shouldSave === 0) {
          try {
            this.dbManager
              .details()
              .updateContent(this.pendingDraft.uuid, this.pendingDraft.content);
          } catch (error) {
            event.preventDefault();
            dialog.showErrorBox('Could not save changes', String(error));
            return;
          }
        }
        this.pendingDraft = null;
      }
      this.sessionStore.update({
        windowBounds: window.getNormalBounds(),
        maximized: window.isMaximized(),
        zoomLevel: window.webContents.getZoomLevel(),
      });
    });

    window.on('closed', () => {
      if (this.mainWindow === window) this.mainWindow = null;
    });
    window.once('ready-to-show', () => window.show());
    window.webContents.setWindowOpenHandler(({ url }) => {
      void shell.openExternal(url);
      return { action: 'deny' };
    });

    this.mainWindow = window;

    if (process.env.ELECTRON_RENDERER_URL) {
      await window.loadURL(DEV_SERVER_URL);
      window.webContents.openDevTools({ mode: 'detach' });
    } else {
      await window.loadFile(path.join(__dirname, '../../dist/index.html'));
    }
  }

  private toResult(error: unknown): Result<never> {
    const appErr = toAppError(error);
    return err(appErr.code, appErr.message, appErr.details);
  }

  private register(
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown | Promise<unknown>,
  ): void {
    ipcMain.handle(channel, async (event, ...args) => {
      try {
        return await handler(event, ...args);
      } catch (error) {
        return this.toResult(error);
      }
    });
  }

  private registerAsync<T>(
    channel: string,
    handler: (event: IpcMainInvokeEvent, arg: T) => Promise<unknown>,
  ): void {
    this.register(channel, async (event, args) => handler(event, args as T));
  }

  async pickOpenFile(title: string, extensions: string[]): Promise<Result<string | null>> {
    const window = this.getWindow();
    const settings = this.settingsStore.get();
    const result = await dialog.showOpenDialog(window!, {
      title,
      defaultPath: settings.defaultDatabaseDirectory || undefined,
      filters: [{ name: 'Knowledge Base', extensions }],
      properties: ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) return ok(null);
    return ok(result.filePaths[0] ?? null);
  }

  setupIpc(): void {
    this.register(IPC_CHANNELS.zoomStep, async (_e, step) => {
      if (step !== 0.5 && step !== -0.5) return err('VALIDATION_ERROR', 'Invalid zoom step.');
      const contents = this.getWindow()?.webContents;
      if (contents) contents.setZoomLevel(contents.getZoomLevel() + step);
      return ok(null);
    });
    this.register(IPC_CHANNELS.draftUpdate, async (_e, draft) => {
      if (draft === null) this.pendingDraft = null;
      else if (
        typeof draft === 'object' &&
        draft &&
        'uuid' in draft &&
        'content' in draft &&
        typeof draft.uuid === 'string' &&
        typeof draft.content === 'string'
      )
        this.pendingDraft = { uuid: draft.uuid, content: draft.content };
      else return err('VALIDATION_ERROR', 'Invalid draft.');
      return ok(null);
    });
    this.register(IPC_CHANNELS.sessionGet, async () => ok(this.sessionStore.get()));
    this.register(IPC_CHANNELS.sessionUpdate, async (_e, patch) => {
      if (!patch || typeof patch !== 'object')
        return err('VALIDATION_ERROR', 'Invalid session preferences.');
      const value = patch as Record<string, unknown>;
      const clean: Partial<import('../shared/types').SessionPreferences> = {};
      if (
        value.editorMode === null ||
        value.editorMode === 'live' ||
        value.editorMode === 'raw' ||
        value.editorMode === 'rendered'
      )
        clean.editorMode = value.editorMode;
      for (const key of ['fieldFilter', 'chapterFilter', 'detailFilter'] as const) {
        if (typeof value[key] === 'string') clean[key] = value[key];
      }
      return this.sessionStore.update(clean);
    });
    this.register(IPC_CHANNELS.sessionHome, async () => {
      const saved = this.sessionStore.update({ home: true });
      if (!saved.ok) return saved;
      return this.dbManager.close();
    });
    this.register(IPC_CHANNELS.dbCreate, async (_e, req) => {
      const parsed = req as DatabaseCreateRequest;
      return this.dbManager.create(
        databaseFilePath(parsed.filePath),
        parsed.name,
        parsed.description ?? '',
      );
    });

    this.register(IPC_CHANNELS.dbOpen, async () => {
      const picked = await this.pickOpenFile('Open Knowledge Base', ['kbase', 'kbase.db', 'db']);
      if (!picked.ok) return picked;
      if (!picked.data) return ok(null);
      return this.dbManager.open(picked.data);
    });

    this.register(IPC_CHANNELS.dbOpenPath, async (_e, filePath) => {
      if (typeof filePath !== 'string' || filePath.trim().length === 0) {
        return err('VALIDATION_ERROR', 'Database file path must not be empty.');
      }
      return this.dbManager.open(filePath);
    });

    this.register(IPC_CHANNELS.dbClose, async () => this.dbManager.close());

    this.register(IPC_CHANNELS.dbGetActive, async () => {
      if (!this.dbManager.hasActive()) return ok(null);
      return this.dbManager.getSnapshot();
    });

    this.register(IPC_CHANNELS.dbGetSnapshot, async () => this.dbManager.getSnapshot());

    this.register(IPC_CHANNELS.dbUpdateMeta, async (_e, req) => {
      const parsed = req as DatabaseUpdateMetaRequest;
      return this.dbManager.updateMeta(parsed.name, parsed.description ?? '');
    });

    this.register(IPC_CHANNELS.dbGetRecents, async () => ok(this.recentsStore.list()));

    this.register(IPC_CHANNELS.dbRemoveRecent, async (_e, filePath) => {
      if (typeof filePath !== 'string') {
        return err('VALIDATION_ERROR', 'Database file path must be a string.');
      }
      return ok(this.recentsStore.remove(filePath));
    });

    this.register(IPC_CHANNELS.dbRevealInFolder, async (_e, filePath) => {
      if (typeof filePath !== 'string' || filePath.trim().length === 0) {
        return err('VALIDATION_ERROR', 'A file path is required.');
      }
      try {
        shell.showItemInFolder(filePath);
        return ok(null);
      } catch (error) {
        return this.toResult(error);
      }
    });

    this.register(IPC_CHANNELS.dbSaveLastSelection, async (_e, selection) => {
      const value = selection as LastSelection;
      if (!value || typeof value !== 'object') {
        return err('VALIDATION_ERROR', 'Selection payload is invalid.');
      }
      return this.dbManager.saveLastSelection(value);
    });

    this.register(IPC_CHANNELS.dbPickOpenPath, async () =>
      this.pickOpenFile('Open Knowledge Base', ['kbase', 'kbase.db', 'db']),
    );

    this.register(IPC_CHANNELS.dbPickSavePath, async (_e, suggestedName) => {
      const window = this.getWindow();
      const settings = this.settingsStore.get();
      const suggested = databaseFilePath(
        typeof suggestedName === 'string' && suggestedName.trim().length > 0
          ? suggestedName
          : 'Knowledge Base',
      );
      const result = await dialog.showSaveDialog(window!, {
        title: 'Create Knowledge Base',
        defaultPath: path.join(
          settings.defaultDatabaseDirectory || getDefaultDatabaseDir(),
          suggested,
        ),
        filters: [{ name: 'Knowledge Base', extensions: ['kbase', 'kbase.db'] }],
      });
      if (result.canceled || !result.filePath) return ok(null);
      return ok(result.filePath);
    });

    this.register(IPC_CHANNELS.dbPickDirectory, async () => {
      const window = this.getWindow();
      const settings = this.settingsStore.get();
      const result = await dialog.showOpenDialog(window!, {
        title: 'Select Directory',
        defaultPath: settings.defaultDatabaseDirectory || undefined,
        properties: ['openDirectory', 'createDirectory'],
      });
      if (result.canceled || result.filePaths.length === 0) return ok(null);
      return ok(result.filePaths[0] ?? null);
    });

    this.register(IPC_CHANNELS.fieldList, async () => ok(this.dbManager.fields().list()));
    this.register(IPC_CHANNELS.fieldCreate, async (_e, name) =>
      ok(this.dbManager.fields().create(name as string)),
    );
    this.register(IPC_CHANNELS.fieldRename, async (_e, uuid, name) =>
      ok(this.dbManager.fields().rename(uuid as string, name as string)),
    );
    this.register(IPC_CHANNELS.fieldDelete, async (_e, uuid) => {
      const target = uuid as string;
      const summary = this.dbManager.fields().getDeleteSummary(target);
      this.dbManager.fields().delete(target);
      return ok(summary);
    });
    this.register(IPC_CHANNELS.fieldReorder, async (_e, orderedUuids) => {
      this.dbManager.fields().reorder(orderedUuids as string[]);
      return ok(this.dbManager.fields().list());
    });
    this.register(IPC_CHANNELS.fieldGetDeleteSummary, async (_e, uuid) =>
      ok(this.dbManager.fields().getDeleteSummary(uuid as string)),
    );

    this.register(IPC_CHANNELS.chapterList, async (_e, fieldUuid) =>
      ok(this.dbManager.chapters().listByField(fieldUuid as string)),
    );
    this.register(IPC_CHANNELS.chapterCreate, async (_e, fieldUuid, name) =>
      ok(this.dbManager.chapters().create(fieldUuid as string, name as string)),
    );
    this.register(IPC_CHANNELS.chapterRename, async (_e, uuid, name) =>
      ok(this.dbManager.chapters().rename(uuid as string, name as string)),
    );
    this.register(IPC_CHANNELS.chapterDelete, async (_e, uuid) => {
      const target = uuid as string;
      const summary = this.dbManager.chapters().getDeleteSummary(target);
      this.dbManager.chapters().delete(target);
      return ok(summary);
    });
    this.register(IPC_CHANNELS.chapterReorder, async (_e, fieldUuid, orderedUuids) => {
      this.dbManager.chapters().reorder(fieldUuid as string, orderedUuids as string[]);
      return ok(this.dbManager.chapters().listByField(fieldUuid as string));
    });
    this.register(IPC_CHANNELS.chapterGetDeleteSummary, async (_e, uuid) =>
      ok(this.dbManager.chapters().getDeleteSummary(uuid as string)),
    );

    this.register(IPC_CHANNELS.detailList, async (_e, chapterUuid) =>
      ok(this.dbManager.details().listByChapter(chapterUuid as string)),
    );
    this.register(IPC_CHANNELS.detailGet, async (_e, uuid) => {
      const detail = this.dbManager.details().getByUuid(uuid as string);
      if (!detail) return err('NOT_FOUND', 'The requested detail was not found.');
      return ok(detail);
    });
    this.register(IPC_CHANNELS.detailUpdateContent, async (_e, uuid, content) => {
      const detail = this.dbManager.details().updateContent(uuid as string, content as string);
      if (
        this.pendingDraft &&
        this.pendingDraft.uuid === uuid &&
        this.pendingDraft.content === content
      )
        this.pendingDraft = null;
      return ok(detail);
    });

    this.register(IPC_CHANNELS.tagList, async () => ok(this.dbManager.tags().listAll()));
    this.register(IPC_CHANNELS.tagAttach, async (_e, req) => {
      const parsed = req as TagAttachRequest;
      return ok(this.dbManager.tags().attach(parsed.entityKind, parsed.entityUuid, parsed.tagName));
    });
    this.register(IPC_CHANNELS.tagDetach, async (_e, req) => {
      const parsed = req as TagDetachRequest;
      return ok(this.dbManager.tags().detach(parsed.entityKind, parsed.entityUuid, parsed.tagUuid));
    });
    this.register(IPC_CHANNELS.tagRename, async (_e, req) => {
      const parsed = req as TagRenameRequest;
      return ok(this.dbManager.tags().rename(parsed.tagUuid, parsed.newName));
    });
    this.register(IPC_CHANNELS.tagDelete, async (_e, tagUuid) => {
      this.dbManager.tags().delete(tagUuid as string);
      return ok(null);
    });

    this.register(IPC_CHANNELS.searchGlobal, async (_e, query) =>
      ok(this.dbManager.search().searchGlobal(query as string)),
    );

    this.register(IPC_CHANNELS.archivePickExportPath, async (_e, suggestedName) => {
      const window = this.getWindow();
      const settings = this.settingsStore.get();
      const suggested =
        typeof suggestedName === 'string' && suggestedName.trim().length > 0
          ? suggestedName
          : 'eprompter.kbase';
      const result = await dialog.showSaveDialog(window!, {
        title: 'Export Archive',
        defaultPath: path.join(
          settings.defaultDatabaseDirectory || getDefaultDatabaseDir(),
          suggested,
        ),
        filters: [{ name: 'ePrompter Archive', extensions: ['kbase'] }],
      });
      if (result.canceled || !result.filePath) return ok(null);
      return ok(result.filePath);
    });

    this.register(IPC_CHANNELS.archiveExport, async (_e, req) =>
      this.archiveService.exportArchive(req as ArchiveExportRequest),
    );

    this.register(IPC_CHANNELS.archivePickImportPath, async () =>
      this.pickOpenFile('Import Archive', ['kbase']),
    );

    this.register(IPC_CHANNELS.archivePreviewImport, async (_e, req) =>
      this.archiveService.previewArchiveImport(req as ArchivePreviewRequest),
    );

    this.register(IPC_CHANNELS.archiveApplyImport, async (_e, req) =>
      this.archiveService.applyArchiveImport(req as ArchiveApplyRequest),
    );

    this.register(IPC_CHANNELS.backupCreate, async () => {
      if (!this.dbManager.hasActive()) {
        return err('DB_NOT_OPEN', 'No knowledge base is currently open.');
      }
      const conn = this.dbManager.getActiveConnection();
      const settings = this.settingsStore.get();
      return this.backupService.createBackup(
        conn,
        settings.backupDirectory || getDefaultBackupDir(),
        conn.getMetadata(),
        settings.backupRetentionCount,
      );
    });

    this.register(IPC_CHANNELS.backupList, async () =>
      this.backupService.listBackups(
        this.settingsStore.get().backupDirectory || getDefaultBackupDir(),
      ),
    );

    this.register(IPC_CHANNELS.backupRestore, async (_e, filePath) => {
      if (typeof filePath !== 'string' || filePath.trim().length === 0) {
        return err('VALIDATION_ERROR', 'A backup file path is required.');
      }
      if (!this.dbManager.hasActive()) {
        return err('DB_NOT_OPEN', 'Open a knowledge base before restoring a backup.');
      }
      const targetPath = this.dbManager.getActiveConnection().filePath;
      this.dbManager.close();
      const restored = await this.backupService.restoreBackup(filePath, targetPath);
      if (!restored.ok) {
        await this.dbManager.open(targetPath);
        return restored;
      }
      return this.dbManager.open(targetPath);
    });

    this.register(IPC_CHANNELS.backupDelete, async (_e, filePath) => {
      if (typeof filePath !== 'string' || filePath.trim().length === 0) {
        return err('VALIDATION_ERROR', 'A backup file path is required.');
      }
      return this.backupService.deleteBackup(
        filePath,
        this.settingsStore.get().backupDirectory || getDefaultBackupDir(),
      );
    });

    this.register(IPC_CHANNELS.settingsGet, async () => {
      const settings = this.settingsStore.get();
      return ok({
        ...settings,
        backupDirectory: settings.backupDirectory || getDefaultBackupDir(),
        defaultDatabaseDirectory: settings.defaultDatabaseDirectory || getDefaultDatabaseDir(),
      } satisfies AppSettings);
    });

    this.register(IPC_CHANNELS.settingsUpdate, async (_e, patch) =>
      this.settingsStore.update(patch as Partial<AppSettings>),
    );

    this.register(IPC_CHANNELS.shellOpenExternal, async (_e, url) => {
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
        return err('VALIDATION_ERROR', 'Only http(s) URLs can be opened.');
      }
      await shell.openExternal(url);
      return ok(null);
    });
  }

  dispose(): void {
    try {
      this.dbManager.close();
    } catch {
      // ignore
    }
  }
}

if (process.env.EPROMPTER_TEST_USER_DATA) {
  app.setPath('userData', process.env.EPROMPTER_TEST_USER_DATA);
}
const application = new Application();

app.whenReady().then(async () => {
  application.setupIpc();
  await application.restoreSession();
  await application.createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void application.createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    application.dispose();
    app.quit();
  }
});

app.on('before-quit', () => {
  application.dispose();
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught exception in main process:', error);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection in main process:', reason);
});
