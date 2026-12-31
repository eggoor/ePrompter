import { describe, expect, it } from 'vitest';
import {
  escapeLiteralSubstring,
  filterByNameOrTags,
  findMatchRanges,
  matchesSubstring,
  wrapMatchesInText,
} from '../../src/shared/filter';

describe('escapeLiteralSubstring', () => {
  it('escapes regex metacharacters', () => {
    expect(escapeLiteralSubstring('a.b')).toBe('a\\.b');
    expect(escapeLiteralSubstring('(a|b)*')).toBe('\\(a\\|b\\)\\*');
    expect(escapeLiteralSubstring('[x]^$')).toBe('\\[x\\]\\^\\$');
  });

  it('leaves plain text untouched', () => {
    expect(escapeLiteralSubstring('')).toBe('');
    expect(escapeLiteralSubstring('plain')).toBe('plain');
  });
});

describe('matchesSubstring', () => {
  it('returns true for empty or whitespace-only queries', () => {
    expect(matchesSubstring('anything', '')).toBe(true);
    expect(matchesSubstring('anything', '   ')).toBe(true);
    expect(matchesSubstring('anything', '\t\n')).toBe(true);
  });

  it('matches case-insensitively', () => {
    expect(matchesSubstring('Hello World', 'hello')).toBe(true);
    expect(matchesSubstring('Hello World', 'WORLD')).toBe(true);
    expect(matchesSubstring('Hello World', 'lo wo')).toBe(true);
    expect(matchesSubstring('Hello World', 'xyz')).toBe(false);
  });

  it('applies unicode case folding', () => {
    expect(matchesSubstring('café', 'CAFÉ')).toBe(true);
    expect(matchesSubstring('naïve', 'NAÏVE')).toBe(true);
  });

  it('treats regex special characters literally', () => {
    expect(matchesSubstring('a.b', '.')).toBe(true);
    expect(matchesSubstring('a+b', '+')).toBe(true);
    expect(matchesSubstring('a[b', '[')).toBe(true);
  });
});

describe('filterByNameOrTags', () => {
  const items = [
    { name: 'Apple', tags: [{ name: 'fruit' }] },
    { name: 'Banana', tags: [{ name: 'Fruit' }] },
    { name: 'Carrot', tags: [{ name: 'vegetable' }] },
    { name: 'Durian', tags: [] },
  ];

  it('returns all items unmodified for empty or whitespace-only queries', () => {
    expect(filterByNameOrTags(items, '')).toEqual(items);
    expect(filterByNameOrTags(items, '   ')).toEqual(items);
  });

  it('filters by name and by tag name, case-insensitively', () => {
    expect(filterByNameOrTags(items, 'apple').map((i) => i.name)).toEqual(['Apple']);
    expect(filterByNameOrTags(items, 'VEGETABLE').map((i) => i.name)).toEqual(['Carrot']);
    expect(filterByNameOrTags(items, 'fruit').map((i) => i.name)).toEqual(['Apple', 'Banana']);
    expect(filterByNameOrTags(items, 'zzz')).toEqual([]);
  });

  it('treats regex special characters literally', () => {
    const specials = [
      { name: 'a.b', tags: [] },
      { name: 'a+b', tags: [] },
    ];
    expect(filterByNameOrTags(specials, '.').map((i) => i.name)).toEqual(['a.b']);
    expect(filterByNameOrTags(specials, '+').map((i) => i.name)).toEqual(['a+b']);
    // "." must not act as a regex wildcard.
    expect(filterByNameOrTags(specials, 'a.b').map((i) => i.name)).toEqual(['a.b']);
  });
});

describe('findMatchRanges', () => {
  it('returns an empty array for empty or whitespace-only queries', () => {
    expect(findMatchRanges('hello', '')).toEqual([]);
    expect(findMatchRanges('hello', '   ')).toEqual([]);
  });

  it('finds non-overlapping case-insensitive ranges', () => {
    expect(findMatchRanges('hello world hello', 'HELLO')).toEqual([
      { start: 0, end: 5 },
      { start: 12, end: 17 },
    ]);
  });

  it('does not overlap adjacent matches', () => {
    expect(findMatchRanges('aaa', 'aa')).toEqual([{ start: 0, end: 2 }]);
  });

  it('handles regex special characters and unicode case folding', () => {
    expect(findMatchRanges('a.b a+b', '.')).toEqual([{ start: 1, end: 2 }]);
    expect(findMatchRanges('a.b a+b', '+')).toEqual([{ start: 5, end: 6 }]);
    expect(findMatchRanges('café CAFÉ', 'café')).toEqual([
      { start: 0, end: 4 },
      { start: 5, end: 9 },
    ]);
  });

  it('returns an empty array when there are no matches', () => {
    expect(findMatchRanges('hello', 'xyz')).toEqual([]);
  });
});

describe('wrapMatchesInText', () => {
  it('returns one plain segment for an empty query', () => {
    const result = wrapMatchesInText('hello', '');
    expect(result).toHaveLength(1);
    expect(result.map((s) => s.text).join('')).toBe('hello');
    expect(result.every((s) => !s.isMatch && !s.isActive)).toBe(true);
  });

  it('splits text into segments with ordered match indices', () => {
    const result = wrapMatchesInText('hello world hello', 'hello');
    expect(result.map((s) => s.text).join('')).toBe('hello world hello');
    const matches = result.filter((s) => s.isMatch);
    expect(matches.map((s) => s.matchIndex)).toEqual([0, 1]);
    expect(result[0].text).toBe('hello');
    expect(result[1].text).toBe(' world ');
    expect(result[2].text).toBe('hello');
  });

  it('marks only the active match when activeIndex is given', () => {
    const first = wrapMatchesInText('hello world hello', 'hello', 0);
    const second = wrapMatchesInText('hello world hello', 'hello', 1);
    expect(first.filter((s) => s.isActive).map((s) => s.matchIndex)).toEqual([0]);
    expect(second.filter((s) => s.isActive).map((s) => s.matchIndex)).toEqual([1]);
  });

  it('treats regex special characters literally', () => {
    const result = wrapMatchesInText('a.b a+b', '.');
    expect(result.map((s) => s.text).join('')).toBe('a.b a+b');
    const matches = result.filter((s) => s.isMatch);
    expect(matches).toHaveLength(1);
    expect(matches[0]?.text).toBe('.');
  });
});
