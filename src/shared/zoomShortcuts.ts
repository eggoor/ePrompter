export interface ZoomKeyInput {
  type: string;
  key: string;
  code: string;
  control: boolean;
  meta: boolean;
  alt: boolean;
}

export function zoomShortcutStep(input: ZoomKeyInput): number {
  if (input.type !== 'keyDown' || (!input.control && !input.meta) || input.alt) return 0;
  if (input.key === '+' || input.key === '=' || input.code === 'NumpadAdd') return 0.5;
  if (input.key === '-' || input.code === 'NumpadSubtract') return -0.5;
  return 0;
}
