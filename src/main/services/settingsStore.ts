import fs from 'node:fs';
import path from 'node:path';
import { err, ok, type Result } from '../../shared/errors';
import { DEFAULT_APP_SETTINGS, type AppSettings } from '../../shared/types';
import { validateAppSettingsPatch } from '../../shared/validation';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class SettingsStore {
  private readonly filePath: string;

  constructor(configDir: string) {
    this.filePath = path.join(configDir, 'settings.json');
  }

  getFilePath(): string {
    return this.filePath;
  }

  private ensureDir(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
  }

  private readRaw(): unknown {
    try {
      if (!fs.existsSync(this.filePath)) {
        return null;
      }
      const text = fs.readFileSync(this.filePath, 'utf8');
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  }

  private sanitizeSettings(value: unknown): AppSettings {
    // Start from defaults, then apply any valid known keys from stored value.
    if (!isRecord(value)) {
      return { ...DEFAULT_APP_SETTINGS, panelWidths: { ...DEFAULT_APP_SETTINGS.panelWidths } };
    }
    // Use validateAppSettingsPatch to filter/validate known keys. It rejects unknown keys,
    // so we pick only known keys first.
    const allowedKeys = [
      'theme',
      'editorFontSize',
      'editorLineSpacing',
      'defaultEditorMode',
      'autoSaveEnabled',
      'autoSaveDelayMs',
      'autoBackupEnabled',
      'backupRetentionCount',
      'backupDirectory',
      'defaultDatabaseDirectory',
      'panelWidths',
      'confirmDeletes',
    ] as const;
    const candidate: Record<string, unknown> = {};
    for (const key of allowedKeys) {
      if (key in value) {
        candidate[key] = value[key];
      }
    }
    const validated = validateAppSettingsPatch(candidate);
    if (!validated.ok) {
      // If stored settings are partially invalid, fall back to defaults rather than crashing.
      return { ...DEFAULT_APP_SETTINGS, panelWidths: { ...DEFAULT_APP_SETTINGS.panelWidths } };
    }
    return {
      ...DEFAULT_APP_SETTINGS,
      ...validated.data,
      panelWidths: {
        ...DEFAULT_APP_SETTINGS.panelWidths,
        ...(validated.data.panelWidths ?? {}),
      },
    };
  }

  get(): AppSettings {
    const raw = this.readRaw();
    return this.sanitizeSettings(raw);
  }

  update(patch: Partial<AppSettings>): Result<AppSettings> {
    const validation = validateAppSettingsPatch(patch);
    if (!validation.ok) {
      return validation;
    }
    const current = this.get();
    const merged: AppSettings = {
      ...current,
      ...validation.data,
      panelWidths: {
        ...current.panelWidths,
        ...(validation.data.panelWidths ?? {}),
      },
    };

    try {
      this.ensureDir();
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(merged, null, 2), 'utf8');
      fs.renameSync(tmp, this.filePath);
      return ok(merged);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return err('IO_ERROR', `Could not save settings: ${message}`, { cause: message });
    }
  }
}
