import type { Result } from './errors';
import type {
  EntityKind,
  EditorMode,
  ThemeMode,
  ImportPolicy,
  ExportScope,
  AppSettings,
} from './types';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-7][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function makeValidationError(
  fieldName: string,
  message: string,
  details?: Record<string, unknown>,
): Result<never> {
  return {
    ok: false,
    error: {
      code: 'VALIDATION_ERROR',
      message: `${fieldName}: ${message}`,
      details,
    },
  };
}

export function validateNonEmptyString(
  value: unknown,
  fieldName: string,
  maxLength?: number,
): Result<string> {
  if (typeof value !== 'string') {
    return makeValidationError(fieldName, 'must be a string');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return makeValidationError(fieldName, 'must not be empty');
  }
  if (maxLength !== undefined && trimmed.length > maxLength) {
    return makeValidationError(fieldName, `must not exceed ${maxLength} characters`, {
      maxLength,
    });
  }
  return { ok: true, data: trimmed };
}

export function validateOptionalString(
  value: unknown,
  fieldName: string,
  maxLength?: number,
): Result<string> {
  if (value === undefined || value === null) {
    return { ok: true, data: '' };
  }
  if (typeof value !== 'string') {
    return makeValidationError(fieldName, 'must be a string');
  }
  const trimmed = value.trim();
  if (maxLength !== undefined && trimmed.length > maxLength) {
    return makeValidationError(fieldName, `must not exceed ${maxLength} characters`, {
      maxLength,
    });
  }
  return { ok: true, data: trimmed };
}

export function validateUuid(value: unknown, fieldName = 'uuid'): Result<string> {
  if (typeof value !== 'string') {
    return makeValidationError(fieldName, 'must be a string');
  }
  const normalized = value.toLowerCase();
  if (!UUID_REGEX.test(normalized)) {
    return makeValidationError(fieldName, 'must be a valid UUID');
  }
  return { ok: true, data: normalized };
}

export function validateFilePath(value: unknown, fieldName = 'filePath'): Result<string> {
  if (typeof value !== 'string') {
    return makeValidationError(fieldName, 'must be a string');
  }
  if (value.trim().length === 0) {
    return makeValidationError(fieldName, 'must not be empty');
  }
  if (value.includes('\0')) {
    return makeValidationError(fieldName, 'must not contain null bytes');
  }
  return { ok: true, data: value };
}

export function validateOrderedUuids(value: unknown): Result<string[]> {
  if (!Array.isArray(value)) {
    return makeValidationError('orderedUuids', 'must be an array');
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const item = value[i];
    const uuidResult = validateUuid(item, `orderedUuids[${i}]`);
    if (!uuidResult.ok) {
      return uuidResult;
    }
    const normalized = uuidResult.data;
    if (seen.has(normalized)) {
      return makeValidationError('orderedUuids', 'duplicate UUID found', {
        duplicate: normalized,
      });
    }
    seen.add(normalized);
    result.push(normalized);
  }
  return { ok: true, data: result };
}

export function validateEntityKind(value: unknown): Result<EntityKind> {
  const valid: EntityKind[] = ['field', 'chapter', 'detail'];
  if (typeof value !== 'string' || !valid.includes(value as EntityKind)) {
    return makeValidationError('entityKind', 'must be one of: field, chapter, detail');
  }
  return { ok: true, data: value as EntityKind };
}

export function validateEditorMode(value: unknown): Result<EditorMode> {
  const valid: EditorMode[] = ['rendered', 'live', 'raw'];
  if (typeof value !== 'string' || !valid.includes(value as EditorMode)) {
    return makeValidationError('editorMode', 'must be one of: rendered, live, raw');
  }
  return { ok: true, data: value as EditorMode };
}

export function validateThemeMode(value: unknown): Result<ThemeMode> {
  const valid: ThemeMode[] = ['system', 'light', 'dark'];
  if (typeof value !== 'string' || !valid.includes(value as ThemeMode)) {
    return makeValidationError('theme', 'must be one of: system, light, dark');
  }
  return { ok: true, data: value as ThemeMode };
}

export function validateImportPolicy(value: unknown): Result<ImportPolicy> {
  const valid: ImportPolicy[] = ['merge', 'skip', 'replace'];
  if (typeof value !== 'string' || !valid.includes(value as ImportPolicy)) {
    return makeValidationError('importPolicy', 'must be one of: merge, skip, replace');
  }
  return { ok: true, data: value as ImportPolicy };
}

export function validateExportScope(value: unknown): Result<ExportScope> {
  if (typeof value !== 'object' || value === null) {
    return makeValidationError('exportScope', 'must be an object');
  }
  const scope = value as Record<string, unknown>;
  if (!('kind' in scope)) {
    return makeValidationError('exportScope', 'missing kind property');
  }
  const kind = scope.kind;
  if (kind === 'full') {
    return { ok: true, data: { kind: 'full' } };
  }
  if (kind === 'fields' || kind === 'chapters' || kind === 'details') {
    const uuidKeyMap = {
      fields: 'fieldUuids',
      chapters: 'chapterUuids',
      details: 'detailUuids',
    } as const;
    const uuidKey = uuidKeyMap[kind];
    if (!Array.isArray(scope[uuidKey])) {
      return makeValidationError('exportScope', `${uuidKey} must be an array`);
    }
    const uuidResult = validateOrderedUuids(scope[uuidKey]);
    if (!uuidResult.ok) {
      return uuidResult;
    }
    if (kind === 'fields') {
      return { ok: true, data: { kind, fieldUuids: uuidResult.data } };
    }
    if (kind === 'chapters') {
      return { ok: true, data: { kind, chapterUuids: uuidResult.data } };
    }
    return { ok: true, data: { kind, detailUuids: uuidResult.data } };
  }
  return makeValidationError('exportScope', 'invalid kind');
}

export function validateTagName(value: unknown): Result<string> {
  if (typeof value !== 'string') {
    return makeValidationError('tagName', 'must be a string');
  }
  // Trim and collapse internal whitespace
  const trimmed = value.trim();
  const collapsed = trimmed.replace(/\s+/g, ' ');
  if (collapsed.length === 0) {
    return makeValidationError('tagName', 'must not be empty');
  }
  if (collapsed.length > 100) {
    return makeValidationError('tagName', 'must not exceed 100 characters');
  }
  // Check for control characters
  if (/[\x00-\x1F\x7F]/.test(collapsed)) {
    return makeValidationError('tagName', 'must not contain control characters');
  }
  return { ok: true, data: collapsed };
}

export function validateAppSettingsPatch(value: unknown): Result<Partial<AppSettings>> {
  if (typeof value !== 'object' || value === null) {
    return makeValidationError('settings', 'must be an object');
  }
  const patch = value as Record<string, unknown>;
  const allowedKeys = new Set([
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
  ]);
  // Check for unknown keys
  for (const key of Object.keys(patch)) {
    if (!allowedKeys.has(key)) {
      return makeValidationError('settings', `unknown property: ${key}`);
    }
  }
  const result: Partial<AppSettings> = {};
  if ('theme' in patch) {
    const themeResult = validateThemeMode(patch.theme);
    if (!themeResult.ok) return themeResult;
    result.theme = themeResult.data;
  }
  if ('editorFontSize' in patch) {
    const v = patch.editorFontSize;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 10 || v > 32) {
      return makeValidationError('editorFontSize', 'must be an integer between 10 and 32');
    }
    result.editorFontSize = v;
  }
  if ('editorLineSpacing' in patch) {
    const v = patch.editorLineSpacing;
    if (typeof v !== 'number' || v < 1.0 || v > 3.0) {
      return makeValidationError('editorLineSpacing', 'must be a number between 1.0 and 3.0');
    }
    result.editorLineSpacing = v;
  }
  if ('defaultEditorMode' in patch) {
    const modeResult = validateEditorMode(patch.defaultEditorMode);
    if (!modeResult.ok) return modeResult;
    result.defaultEditorMode = modeResult.data;
  }
  if ('autoSaveEnabled' in patch) {
    const v = patch.autoSaveEnabled;
    if (typeof v !== 'boolean') {
      return makeValidationError('autoSaveEnabled', 'must be a boolean');
    }
    result.autoSaveEnabled = v;
  }
  if ('autoSaveDelayMs' in patch) {
    const v = patch.autoSaveDelayMs;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 100 || v > 60000) {
      return makeValidationError('autoSaveDelayMs', 'must be an integer between 100 and 60000');
    }
    result.autoSaveDelayMs = v;
  }
  if ('autoBackupEnabled' in patch) {
    const v = patch.autoBackupEnabled;
    if (typeof v !== 'boolean') {
      return makeValidationError('autoBackupEnabled', 'must be a boolean');
    }
    result.autoBackupEnabled = v;
  }
  if ('backupRetentionCount' in patch) {
    const v = patch.backupRetentionCount;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 200) {
      return makeValidationError('backupRetentionCount', 'must be an integer between 1 and 200');
    }
    result.backupRetentionCount = v;
  }
  if ('backupDirectory' in patch) {
    const v = patch.backupDirectory;
    if (typeof v !== 'string') {
      return makeValidationError('backupDirectory', 'must be a string');
    }
    result.backupDirectory = v;
  }
  if ('defaultDatabaseDirectory' in patch) {
    const v = patch.defaultDatabaseDirectory;
    if (typeof v !== 'string') {
      return makeValidationError('defaultDatabaseDirectory', 'must be a string');
    }
    result.defaultDatabaseDirectory = v;
  }
  if ('panelWidths' in patch) {
    const v = patch.panelWidths;
    if (typeof v !== 'object' || v === null) {
      return makeValidationError('panelWidths', 'must be an object');
    }
    const pw = v as Record<string, unknown>;
    if (typeof pw.fields !== 'number' || pw.fields < 160 || pw.fields > 1200) {
      return makeValidationError('panelWidths.fields', 'must be a number between 160 and 1200');
    }
    if (typeof pw.chapters !== 'number' || pw.chapters < 160 || pw.chapters > 1200) {
      return makeValidationError('panelWidths.chapters', 'must be a number between 160 and 1200');
    }
    result.panelWidths = { fields: pw.fields, chapters: pw.chapters };
  }
  if ('confirmDeletes' in patch) {
    const v = patch.confirmDeletes;
    if (typeof v !== 'boolean') {
      return makeValidationError('confirmDeletes', 'must be a boolean');
    }
    result.confirmDeletes = v;
  }
  return { ok: true, data: result };
}

export function validateExternalUrl(value: unknown): Result<string> {
  if (typeof value !== 'string') {
    return makeValidationError('url', 'must be a string');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return makeValidationError('url', 'must not be empty');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return makeValidationError('url', 'must be a valid URL');
  }
  const allowedProtocols = ['http:', 'https:', 'mailto:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    return makeValidationError('url', 'protocol must be http:, https:, or mailto:');
  }
  return { ok: true, data: trimmed };
}
