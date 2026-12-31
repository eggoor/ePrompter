import { describe, expect, it } from 'vitest';
import type { Result } from '../../src/shared/errors';
import {
  validateAppSettingsPatch,
  validateEditorMode,
  validateEntityKind,
  validateExportScope,
  validateExternalUrl,
  validateFilePath,
  validateImportPolicy,
  validateNonEmptyString,
  validateOptionalString,
  validateOrderedUuids,
  validateTagName,
  validateThemeMode,
  validateUuid,
} from '../../src/shared/validation';

const UUID_A = '123e4567-e89b-42d3-a456-426614174000';
const UUID_B = '123e4567-e89b-42d3-a456-426614174001';

function expectOk<T>(result: Result<T>): T {
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  }
  return result.data;
}

function expectErr(result: Result<unknown>): void {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('expected an error result');
  expect(result.error.code).toBe('VALIDATION_ERROR');
  expect(result.error.message.length).toBeGreaterThan(0);
}

describe('validateNonEmptyString', () => {
  it('accepts a non-empty string and returns the trimmed value', () => {
    expect(expectOk(validateNonEmptyString('  hello  ', 'name'))).toBe('hello');
  });

  it('rejects non-strings, empty strings and whitespace-only strings', () => {
    expectErr(validateNonEmptyString(undefined, 'name'));
    expectErr(validateNonEmptyString(null, 'name'));
    expectErr(validateNonEmptyString(42, 'name'));
    expectErr(validateNonEmptyString('', 'name'));
    expectErr(validateNonEmptyString('   \t\n', 'name'));
  });

  it('enforces the maximum length', () => {
    expect(expectOk(validateNonEmptyString('abcde', 'name', 5))).toBe('abcde');
    expectErr(validateNonEmptyString('abcdef', 'name', 5));
  });
});

describe('validateOptionalString', () => {
  it('converts undefined and null to an empty string', () => {
    expect(expectOk(validateOptionalString(undefined, 'description'))).toBe('');
    expect(expectOk(validateOptionalString(null, 'description'))).toBe('');
  });

  it('trims strings and returns an empty string for blank input', () => {
    expect(expectOk(validateOptionalString('  hi  ', 'description'))).toBe('hi');
    expect(expectOk(validateOptionalString('   ', 'description'))).toBe('');
  });

  it('rejects non-strings and strings that are too long', () => {
    expectErr(validateOptionalString(123, 'description'));
    expectErr(validateOptionalString({}, 'description'));
    expectErr(validateOptionalString('abcdef', 'description', 5));
  });
});

describe('validateUuid', () => {
  it('accepts RFC 4122 v1-v7 UUIDs and normalizes to lowercase', () => {
    expect(expectOk(validateUuid('123e4567-e89b-42d3-a456-426614174000'))).toBe(
      '123e4567-e89b-42d3-a456-426614174000',
    );
    expect(expectOk(validateUuid('123E4567-E89B-42D3-A456-426614174001'))).toBe(
      '123e4567-e89b-42d3-a456-426614174001',
    );
  });

  it('rejects malformed UUIDs and unsupported versions', () => {
    expectErr(validateUuid('not-a-uuid'));
    expectErr(validateUuid(''));
    expectErr(validateUuid(123));
    expectErr(validateUuid('123e4567-e89b-02d3-a456-426614174000'));
  });
});

describe('validateFilePath', () => {
  it('accepts non-empty paths', () => {
    expect(expectOk(validateFilePath('/tmp/kbase.db'))).toBe('/tmp/kbase.db');
  });

  it('rejects empty, whitespace-only and NUL-containing paths', () => {
    expectErr(validateFilePath(''));
    expectErr(validateFilePath('   '));
    expectErr(validateFilePath('/tmp/kbase\u0000.db'));
    expectErr(validateFilePath(null));
  });
});

describe('validateOrderedUuids', () => {
  it('preserves order and normalizes to lowercase', () => {
    expect(expectOk(validateOrderedUuids([UUID_B.toUpperCase(), UUID_A]))).toEqual([
      UUID_B,
      UUID_A,
    ]);
  });

  it('rejects non-arrays, invalid entries and duplicates', () => {
    expectErr(validateOrderedUuids('not-an-array'));
    expectErr(validateOrderedUuids([UUID_A, 'not-a-uuid']));
    expectErr(validateOrderedUuids([UUID_A, UUID_A]));
    expectErr(validateOrderedUuids([UUID_A, UUID_A.toUpperCase()]));
  });

  it('accepts an empty array', () => {
    expect(expectOk(validateOrderedUuids([]))).toEqual([]);
  });
});

describe('enum validators', () => {
  it('validates entity kinds', () => {
    expect(expectOk(validateEntityKind('field'))).toBe('field');
    expect(expectOk(validateEntityKind('chapter'))).toBe('chapter');
    expect(expectOk(validateEntityKind('detail'))).toBe('detail');
    expectErr(validateEntityKind('unknown'));
    expectErr(validateEntityKind(undefined));
  });

  it('validates editor modes', () => {
    expect(expectOk(validateEditorMode('rendered'))).toBe('rendered');
    expect(expectOk(validateEditorMode('live'))).toBe('live');
    expect(expectOk(validateEditorMode('raw'))).toBe('raw');
    expectErr(validateEditorMode('preview'));
  });

  it('validates theme modes', () => {
    expect(expectOk(validateThemeMode('system'))).toBe('system');
    expect(expectOk(validateThemeMode('light'))).toBe('light');
    expect(expectOk(validateThemeMode('dark'))).toBe('dark');
    expectErr(validateThemeMode('blue'));
  });

  it('validates import policies', () => {
    expect(expectOk(validateImportPolicy('merge'))).toBe('merge');
    expect(expectOk(validateImportPolicy('skip'))).toBe('skip');
    expect(expectOk(validateImportPolicy('replace'))).toBe('replace');
    expectErr(validateImportPolicy('overwrite'));
  });
});

describe('validateExportScope', () => {
  it('accepts a full export scope', () => {
    expect(expectOk(validateExportScope({ kind: 'full' }))).toEqual({ kind: 'full' });
  });

  it('accepts scoped exports with valid UUIDs', () => {
    expect(expectOk(validateExportScope({ kind: 'fields', fieldUuids: [UUID_A] }))).toEqual({
      kind: 'fields',
      fieldUuids: [UUID_A],
    });
    expect(expectOk(validateExportScope({ kind: 'chapters', chapterUuids: [UUID_A] }))).toEqual({
      kind: 'chapters',
      chapterUuids: [UUID_A],
    });
    expect(expectOk(validateExportScope({ kind: 'details', detailUuids: [UUID_A] }))).toEqual({
      kind: 'details',
      detailUuids: [UUID_A],
    });
  });

  it('rejects malformed scopes', () => {
    expectErr(validateExportScope(null));
    expectErr(validateExportScope({ kind: 'unknown' }));
    expectErr(validateExportScope({ kind: 'fields' }));
    expectErr(validateExportScope({ kind: 'fields', fieldUuids: 'not-an-array' }));
    expectErr(validateExportScope({ kind: 'fields', fieldUuids: ['not-a-uuid'] }));
    expectErr(validateExportScope({ kind: 'chapters', chapterUuids: [123] }));
  });
});

describe('validateTagName', () => {
  it('trims, collapses whitespace and returns the display name', () => {
    expect(expectOk(validateTagName('  Hello   World \t '))).toBe('Hello World');
  });

  it('rejects empty, overlong and control-character names', () => {
    expectErr(validateTagName(''));
    expectErr(validateTagName('   '));
    expectErr(validateTagName('a'.repeat(101)));
    expectErr(validateTagName('bad\u0007tag'));
    expectErr(validateTagName(null));
  });

  it('accepts names at the maximum length', () => {
    expect(expectOk(validateTagName('a'.repeat(100)))).toBe('a'.repeat(100));
  });
});

describe('validateExternalUrl', () => {
  it('accepts http, https and mailto URLs and trims input', () => {
    expect(expectOk(validateExternalUrl('  https://example.com  '))).toBe('https://example.com');
    expect(expectOk(validateExternalUrl('http://example.com'))).toBe('http://example.com');
    expect(expectOk(validateExternalUrl('mailto:user@example.com'))).toBe(
      'mailto:user@example.com',
    );
  });

  it('rejects unsafe schemes and malformed values', () => {
    expectErr(validateExternalUrl('javascript:alert(1)'));
    expectErr(validateExternalUrl('data:text/html,<script>alert(1)</script>'));
    expectErr(validateExternalUrl('file:///etc/passwd'));
    expectErr(validateExternalUrl('vbscript:msgbox(1)'));
    expectErr(validateExternalUrl('//example.com/path'));
    expectErr(validateExternalUrl('not a url'));
    expectErr(validateExternalUrl(''));
    expectErr(validateExternalUrl(undefined));
  });
});

describe('validateAppSettingsPatch', () => {
  it('accepts a valid partial patch and returns only the provided keys', () => {
    const patch = {
      theme: 'dark',
      editorFontSize: 16,
      editorLineSpacing: 2,
      autoSaveDelayMs: 1000,
      backupRetentionCount: 5,
      confirmDeletes: false,
      panelWidths: { fields: 300, chapters: 320 },
    };
    const result = expectOk(validateAppSettingsPatch(patch));
    expect(result).toEqual(patch);
  });

  it('rejects non-objects and unknown keys', () => {
    expectErr(validateAppSettingsPatch(null));
    expectErr(validateAppSettingsPatch('settings'));
    expectErr(validateAppSettingsPatch({ unknownKey: true }));
  });

  it('enforces numeric ranges', () => {
    expectErr(validateAppSettingsPatch({ editorFontSize: 9 }));
    expectErr(validateAppSettingsPatch({ editorFontSize: 33 }));
    expectErr(validateAppSettingsPatch({ editorLineSpacing: 0.5 }));
    expectErr(validateAppSettingsPatch({ editorLineSpacing: 3.5 }));
    expectErr(validateAppSettingsPatch({ autoSaveDelayMs: 50 }));
    expectErr(validateAppSettingsPatch({ autoSaveDelayMs: 70000 }));
    expectErr(validateAppSettingsPatch({ backupRetentionCount: 0 }));
    expectErr(validateAppSettingsPatch({ backupRetentionCount: 201 }));
    expectErr(validateAppSettingsPatch({ panelWidths: { fields: 100, chapters: 200 } }));
    expectErr(validateAppSettingsPatch({ panelWidths: { fields: 200, chapters: 5000 } }));
  });

  it('rejects invalid enum, boolean and string values', () => {
    expectErr(validateAppSettingsPatch({ theme: 'blue' }));
    expectErr(validateAppSettingsPatch({ defaultEditorMode: 'preview' }));
    expectErr(validateAppSettingsPatch({ autoSaveEnabled: 'yes' }));
    expectErr(validateAppSettingsPatch({ backupDirectory: 42 }));
  });
});
