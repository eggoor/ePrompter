import { describe, expect, it } from 'vitest';
import { zoomShortcutStep } from '../../src/shared/zoomShortcuts';

const base = { type: 'keyDown', key: '', code: '', control: true, meta: false, alt: false };

describe('zoom shortcuts', () => {
  it('accepts plus, equals, minus and numeric keypad keys', () => {
    expect(zoomShortcutStep({ ...base, key: '+' })).toBe(0.5);
    expect(zoomShortcutStep({ ...base, key: '=' })).toBe(0.5);
    expect(zoomShortcutStep({ ...base, code: 'NumpadAdd' })).toBe(0.5);
    expect(zoomShortcutStep({ ...base, key: '-' })).toBe(-0.5);
    expect(zoomShortcutStep({ ...base, code: 'NumpadSubtract' })).toBe(-0.5);
    expect(zoomShortcutStep({ ...base, control: false, meta: true, key: '+' })).toBe(0.5);
  });

  it('ignores plain typing, Alt combinations and key releases', () => {
    expect(zoomShortcutStep({ ...base, control: false, key: '+' })).toBe(0);
    expect(zoomShortcutStep({ ...base, alt: true, key: '-' })).toBe(0);
    expect(zoomShortcutStep({ ...base, type: 'keyUp', key: '+' })).toBe(0);
  });
});
