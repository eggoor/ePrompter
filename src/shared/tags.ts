import type { Tag } from './types';

export function cleanTagDisplayName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function normalizeTagName(raw: string): string {
  return cleanTagDisplayName(raw).toLowerCase();
}

export function dedupeTags<T extends { name: string }>(tags: T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const tag of tags) {
    const normalized = tag.name.toLowerCase();
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(tag);
    }
  }
  return result;
}

export function filterTagSuggestions(
  existing: Tag[],
  query: string,
  alreadyAttached: Pick<Tag, 'normalizedName' | 'name'>[],
): Tag[] {
  const attachedNormalized = new Set(alreadyAttached.map((t) => t.normalizedName.toLowerCase()));
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = existing
    .filter((tag) => !attachedNormalized.has(tag.normalizedName.toLowerCase()))
    .filter((tag) => tag.normalizedName.includes(normalizedQuery));
  return filtered.sort((a, b) => a.name.localeCompare(b.name));
}
