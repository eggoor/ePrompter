import { describe, expect, it } from 'vitest';
import type { Tag } from '../../src/shared/types';
import {
  cleanTagDisplayName,
  dedupeTags,
  filterTagSuggestions,
  normalizeTagName,
} from '../../src/shared/tags';

function makeTag(uuid: string, name: string): Tag {
  return { uuid, name, normalizedName: name.toLowerCase(), createdAt: '', updatedAt: '' };
}

describe('cleanTagDisplayName', () => {
  it('trims and collapses internal whitespace', () => {
    expect(cleanTagDisplayName('  Hello   World \t ')).toBe('Hello World');
  });

  it('leaves already clean values untouched', () => {
    expect(cleanTagDisplayName('hello')).toBe('hello');
    expect(cleanTagDisplayName('')).toBe('');
  });
});

describe('normalizeTagName', () => {
  it('cleans and lowercases the display name', () => {
    expect(normalizeTagName('  Mixed   Case  ')).toBe('mixed case');
    expect(normalizeTagName('TAG')).toBe('tag');
  });

  it('applies unicode case folding', () => {
    expect(normalizeTagName('CAFÉ')).toBe('café');
  });
});

describe('dedupeTags', () => {
  it('dedupes case-insensitively, keeping the first display casing and order', () => {
    const result = dedupeTags([
      makeTag('1', 'Alpha'),
      makeTag('2', 'beta'),
      makeTag('3', 'ALPHA'),
      makeTag('4', 'Beta'),
    ]);
    expect(result.map((t) => t.uuid)).toEqual(['1', '2']);
    expect(result.map((t) => t.name)).toEqual(['Alpha', 'beta']);
  });

  it('returns an empty array unchanged', () => {
    expect(dedupeTags([])).toEqual([]);
  });
});

describe('filterTagSuggestions', () => {
  const existing = [makeTag('1', 'Avocado'), makeTag('2', 'Apple'), makeTag('3', 'banana')];

  it('matches the query as a substring of the normalized name, sorted by name', () => {
    const result = filterTagSuggestions(existing, 'a', []);
    // "Apple", "Avocado", "banana" all contain "a" (case-insensitive); sorted by name.
    expect(result.map((t) => t.name)).toEqual(['Apple', 'Avocado', 'banana']);
  });

  it('excludes tags that are already attached, case-insensitively', () => {
    const attached = [{ name: 'APPLE', normalizedName: 'apple' }];
    const result = filterTagSuggestions(existing, 'a', attached);
    expect(result.map((t) => t.name)).toEqual(['Avocado', 'banana']);
  });

  it('returns an empty array when nothing matches', () => {
    expect(filterTagSuggestions(existing, 'zzz', [])).toEqual([]);
  });

  it('treats regex special characters literally', () => {
    const specials = [makeTag('1', 'C++'), makeTag('2', 'C#')];
    expect(filterTagSuggestions(specials, '+', []).map((t) => t.name)).toEqual(['C++']);
  });
});
