export function escapeLiteralSubstring(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function matchesSubstring(haystack: string, query: string): boolean {
  if (query.trim() === '') {
    return true;
  }
  return haystack.toLowerCase().includes(query.toLowerCase());
}

export function filterByNameOrTags<T extends { name: string; tags: Array<{ name: string }> }>(
  items: T[],
  query: string,
): T[] {
  const trimmed = query.trim();
  if (trimmed === '') {
    return items;
  }
  const lowerQuery = trimmed.toLowerCase();
  return items.filter(
    (item) =>
      item.name.toLowerCase().includes(lowerQuery) ||
      item.tags.some((tag) => tag.name.toLowerCase().includes(lowerQuery)),
  );
}

export function findMatchRanges(
  text: string,
  query: string,
): Array<{ start: number; end: number }> {
  if (query.trim() === '') {
    return [];
  }
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const ranges: Array<{ start: number; end: number }> = [];
  let index = 0;
  while (true) {
    const found = lowerText.indexOf(lowerQuery, index);
    if (found === -1) {
      break;
    }
    ranges.push({ start: found, end: found + query.length });
    index = found + query.length;
  }
  return ranges;
}

export interface TextSegment {
  text: string;
  isMatch: boolean;
  isActive: boolean;
  matchIndex: number;
}

export function wrapMatchesInText(
  text: string,
  query: string,
  activeIndex?: number,
): TextSegment[] {
  if (query.trim() === '') {
    return [{ text, isMatch: false, isActive: false, matchIndex: -1 }];
  }
  const ranges = findMatchRanges(text, query);
  if (ranges.length === 0) {
    return [{ text, isMatch: false, isActive: false, matchIndex: -1 }];
  }
  const segments: TextSegment[] = [];
  let lastEnd = 0;
  for (let i = 0; i < ranges.length; i++) {
    const range = ranges[i];
    if (!range) continue;
    const { start, end } = range;
    if (start > lastEnd) {
      segments.push({
        text: text.slice(lastEnd, start),
        isMatch: false,
        isActive: false,
        matchIndex: -1,
      });
    }
    segments.push({
      text: text.slice(start, end),
      isMatch: true,
      isActive: activeIndex !== undefined && activeIndex === i,
      matchIndex: i,
    });
    lastEnd = end;
  }
  if (lastEnd < text.length) {
    segments.push({
      text: text.slice(lastEnd),
      isMatch: false,
      isActive: false,
      matchIndex: -1,
    });
  }
  return segments;
}
